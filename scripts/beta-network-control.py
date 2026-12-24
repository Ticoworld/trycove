import http.client
import json
import socket
import ssl
import struct
import time


def sample(label, host, port, path=None):
    started = time.monotonic()
    elapsed = lambda: round((time.monotonic() - started) * 1000)
    record = {"target": label}
    stage = "dns"
    try:
        socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        record["dns_ms"] = elapsed()
        stage = "tcp"
        with socket.create_connection((host, port), timeout=12) as connection:
            record["tcp_at_ms"] = elapsed()
            stage = "tls"
            if port == 5432:
                connection.sendall(struct.pack("!II", 8, 80877103))
                if connection.recv(1) != b"S":
                    raise ValueError("PostgreSQL did not accept SSLRequest")
            with ssl.create_default_context().wrap_socket(connection, server_hostname=host) as secure:
                record["tls_at_ms"] = elapsed()
                if path is not None:
                    stage = "http"
                    payload = b'{"jsonrpc":"2.0","id":1,"method":"get_block_hash","params":["0x0"]}' if label.startswith("pudge") else b""
                    method = "POST" if payload else "GET"
                    secure.sendall(
                        f"{method} {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n"
                        f"Content-Type: application/json\r\nContent-Length: {len(payload)}\r\n\r\n".encode() + payload
                    )
                    response = http.client.HTTPResponse(secure)
                    response.begin()
                    record["http_status"] = response.status
                    record["response_at_ms"] = elapsed()
                    if payload:
                        record["pudge_genesis_matches"] = json.loads(response.read())["result"] == (
                            "0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606"
                        )
    except (OSError, ValueError, KeyError, http.client.HTTPException) as error:
        record.update(failed_stage=stage, error_type=type(error).__name__, failed_at_ms=elapsed())
    print(json.dumps(record), flush=True)


if __name__ == "__main__":
    suffix = ".c-5.us-east-1.aws.neon.tech"
    sample("neon-direct", "ep-misty-fog-amof931j" + suffix, 5432)
    sample("neon-pooled", "ep-misty-fog-amof931j-pooler" + suffix, 5432)
    sample("pudge-primary", "testnet.ckbapp.dev", 443, "/")
    sample("pudge-independent", "testnet.ckb.dev", 443, "/")
    sample("protected-preview", "trycove-phase1-preview-git-4737b2-timothy-chinecherems-projects.vercel.app", 443, "/")
