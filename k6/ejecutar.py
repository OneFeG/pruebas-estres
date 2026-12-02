"""Ejecutar desde la raiz con el Compose de ensayo levantado."""
import csv
import datetime as dt
import json
import os
from pathlib import Path
import subprocess as sp
import time
from urllib.error import URLError
from urllib.request import urlopen


def run(*args, stdin=None):
    return sp.run(args, input=stdin, capture_output=True, text=True,
                  encoding="utf-8", errors="replace", check=True, timeout=30).stdout.strip()


def main():
    compose = ["docker", "compose", "-p", "ruta-ensayo", "-f", "docker-compose.yml",
               "-f", "k6/compose.ensayo.yml"]
    api = run(*compose, "ps", "-q", "api")
    info = json.loads(run("docker", "inspect", api))[0]
    limits = info["HostConfig"]
    assert (limits["NanoCpus"], limits["Memory"]) == (10**9, 512 * 1024**2)
    assert "DB_POOL_MAX=50" in info["Config"]["Env"]
    for intento in range(15):
        try:
            with urlopen("http://127.0.0.1:13080/salud", timeout=2) as r:
                assert json.load(r)["estado"] == "ok"
            break
        except (URLError, ConnectionError, TimeoutError):
            if intento == 14:
                raise
            time.sleep(1)
    out = Path("evidencia") / dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    out.mkdir(parents=True)
    (out / "entorno.txt").write_text(
        f"NanoCpus={limits['NanoCpus']} Memory={limits['Memory']} Pool=50\n"
        + run("docker", "info", "--format", "Docker {{.ServerVersion}}; VM {{.NCPU}} CPU; {{.MemTotal}} bytes")
        + "\n" + run("k6", "version"), encoding="utf-8")
    db = [*compose, "exec", "-T", "db", "psql", "-X", "-v", "ON_ERROR_STOP=1",
          "-U", "ruta", "-d", "rutasegura"]
    audit = Path("k6/auditoria.sql").read_text()
    for perfil in ("escalonado", "pico"):
        def auditar(cuando):
            (out / f"{perfil}-{cuando}.txt").write_text(run(*db, stdin=audit), encoding="utf-8")
        auditar("antes")
        env = {**os.environ, "PERFIL": perfil, "RESUMEN": str(out / f"{perfil}.json")}
        with (out / f"{perfil}.log").open("w", encoding="utf-8") as log, (
            out / f"{perfil}-recursos.csv"
        ).open("w", newline="", encoding="utf-8") as resources:
            w = csv.writer(resources)
            w.writerow(["utc", "cpu_api", "memoria_api", "conexiones_api", "activas",
                        "reinicios", "oom", "estado", "nota"])
            with sp.Popen(["k6", "run", "--quiet", "k6/estres.js"], env=env,
                          stdout=log, stderr=log) as k6:
                while k6.poll() is None:
                    row = [dt.datetime.now(dt.timezone.utc).isoformat()] + [""] * 8
                    for start, cmd in [
                        (1, ["docker", "stats", "--no-stream", "--format",
                             "{{.CPUPerc}}|{{.MemUsage}}", api]),
                        (3, [*db, "-At", "-F", "|", "-c",
                             "SELECT count(*),count(*) FILTER (WHERE state='active') "
                             "FROM pg_stat_activity WHERE application_name='api_ensayo'"]),
                        (5, ["docker", "inspect", "--format",
                             "{{.RestartCount}}|{{.State.OOMKilled}}|{{.State.Status}}", api]),
                    ]:
                        try:
                            fields = run(*cmd).split("|")
                            row[start:start+len(fields)] = fields
                        except (sp.SubprocessError, OSError) as exc:
                            row[-1] += str(exc) + " "
                    w.writerow(row)
                    resources.flush()
                    try:
                        k6.wait(timeout=10)
                    except sp.TimeoutExpired:
                        pass
        auditar("despues")
        if k6.returncode not in (0, 99) or not (out / f"{perfil}.json").is_file():
            raise RuntimeError(f"{perfil}: ejecucion incompleta, consultar {out}")
        data = json.loads((out / f"{perfil}.json").read_text())
        tabla = ["| Fase | Solicitudes | req/s | p95 (ms) | Error (%) |",
                 "|---|---:|---:|---:|---:|"]
        for f in data["filas"]:
            if f["n"]:
                tabla.append(f"| {f['fase']} | {f['n']} | {f['req_s']:.1f} | "
                             f"{f['p95_ms']:.1f} | {100*f['error']:.2f} |")
            else:
                tabla.append(f"| {f['fase']} | 0 | 0 | sin datos | sin datos |")
        rec = data["recuperacion_confirmada_min"]
        (out / f"{perfil}.md").write_text("\n".join([
            f"# Resultado local: {perfil}", "",
            "Primer nivel medido fuera de criterio: "
            + str(data["primer_escalon_fuera"] or "ninguno con muestras") + ".",
            "Recuperacion confirmada: " + (f"{rec} min." if rec else "no demostrada en 10 min."),
            "", *tabla, "", f"Auditoria: [{perfil}-despues.txt]({perfil}-despues.txt).",
            f"Recursos: [{perfil}-recursos.csv]({perfil}-recursos.csv).",
        ]) + "\n", encoding="utf-8")
    print(out)


if __name__ == "__main__":
    main()
