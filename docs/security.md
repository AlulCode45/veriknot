# Security & Hardening

Panduan ini menjelaskan kontrol keamanan bawaan `veriknot serve` dan batasannya. VeriKnot menjalankan request jaringan, perintah lokal (`cli_act`, `adapter_act`), dan browser (`browser_act`) atas nama flow yang tersimpan. Karena itu, API yang terbuka berarti siapa pun yang dapat menjangkau port server bisa menjalankan kode di host.

---

## 1. Autentikasi Admin Token

```bash
export VERIKNOT_ADMIN_TOKEN="$(openssl rand -hex 24)"
veriknot serve --host 0.0.0.0 --port 8080
# atau: veriknot serve --admin-token <TOKEN>
```

Perilaku saat token diset:

| Rute | Akses |
|---|---|
| `GET /api/v1/health`, `GET /api/v1/status`, `/api/v1/auth/*`, aset Web Studio, `/status` | Publik |
| Semua `/api/*` lainnya & `/metrics` (flow, run, environment, alert, import, template, Prometheus) | Wajib `Authorization: Bearer <token>` **atau** cookie sesi |

- Web Studio menampilkan layar *Sign in*. Login memanggil `POST /api/v1/auth/login` dan server mengeluarkan cookie `veriknot_session` (`HttpOnly`, `SameSite=Strict`, 30 hari). Cookie berisi hash turunan token, bukan token itu sendiri.
- Skrip/CI memakai header Bearer: `curl -H "Authorization: Bearer $VERIKNOT_ADMIN_TOKEN" http://host:8080/api/v1/flows`.
- Perbandingan token memakai pembandingan waktu-konstan atas digest SHA-256.
- Login dibatasi: 5 kegagalan dalam 60 detik memicu `429` untuk semua percobaan login selama jendela itu (limiter global, bukan per-IP).
- Merotasi token (restart dengan token baru) otomatis membatalkan semua sesi lama.

Tanpa token, server tetap berjalan tanpa autentikasi (kompatibel dengan versi sebelumnya) dan mencatat peringatan bila `--host` bukan loopback.

> [!WARNING]
> Token dan cookie dikirim apa adanya lewat HTTP. Jika server dapat dijangkau dari luar mesin lokal, taruh di belakang reverse proxy TLS (Caddy, Nginx, Traefik). Cookie belum memakai atribut `Secure`.

---

## 2. CORS

Secara default **tidak ada header CORS** (hanya same-origin). Studio dilayani dari server yang sama, jadi tidak membutuhkannya. Untuk mengizinkan origin lain:

```bash
veriknot serve --cors-origin https://studio.example.com --cors-origin http://localhost:5173
```

CORS tidak mengizinkan kredensial (cookie) lintas-origin; klien lintas-origin memakai header Bearer.

---

## 3. Penjaga SSRF (`--block-private-networks`)

```bash
veriknot serve --block-private-networks --allow-host api.internal.example.com --allow-host 10.0.0.5
```

Dengan flag ini, node `http_act`, `graphql_act`, `ws_act`, serta `url` dan langkah `goto` pada `browser_act` ditolak (status node `ERROR`, pesan `blocked by network policy`) bila target berupa:

- loopback (`127.0.0.0/8`, `::1`, `localhost`, `*.localhost`)
- jaringan privat RFC 1918, CGNAT `100.64.0.0/10`, unique-local IPv6 (`fc00::/7`)
- link-local, termasuk endpoint metadata cloud `169.254.169.254`
- alamat unspecified/multicast/broadcast

Host pada `--allow-host` dikecualikan. Hostname di-resolve sebelum request dan semua alamat hasil resolve diperiksa.

**Batasan yang perlu diketahui:**
- Redirect tidak divalidasi ulang, sehingga selama kebijakan aktif `http_act` **tidak mengikuti redirect** (`follow_redirects` dipaksa `false`) dan `graphql_act` tidak pernah mengikuti redirect.
- Pemeriksaan dilakukan sebelum koneksi; serangan DNS rebinding (resolve berubah antara pemeriksaan dan koneksi) tidak sepenuhnya tertutup.
- `browser_act`: hanya navigasi eksplisit yang diperiksa. Redirect atau navigasi yang dipicu JavaScript di halaman tidak diperiksa, dan `cdp_url` sengaja tidak dibatasi.
- `cli_act` dan `adapter_act` menjalankan perintah lokal tanpa batasan jaringan. Gunakan `--disable-cli-runner` bila server dipakai bersama.
- Flag ini mati secara default karena memonitor layanan internal adalah kasus pakai yang sah.

---

## 4. Eksekusi Lokal

| Kontrol | Efek |
|---|---|
| `--disable-cli-runner` | Menonaktifkan `cli_act`, `adapter_act`, dan peluncuran Chromium lokal oleh `browser_act` (koneksi ke `cdp_url` jarak jauh tetap diizinkan) |
| Redaksi secret | Nilai secret diganti `[REDACTED]` di output, assertion, dan pesan error |
| Vault | Secret environment dienkripsi AES-256-GCM (`VERIKNOT_MASTER_KEY` / `~/.veriknot/master.key`) |

---

## 5. Rekomendasi Deployment

1. Selalu set `VERIKNOT_ADMIN_TOKEN` jika bind selain `127.0.0.1`.
2. Letakkan di belakang proxy TLS dan batasi akses jaringan (firewall/VPN).
3. Aktifkan `--block-private-networks` bila flow ditulis pengguna yang tidak sepenuhnya dipercaya.
4. Gunakan `--disable-cli-runner` pada server bersama.
5. Docker Compose produksi: lihat `docker-compose.yml` + `deploy/` (VeriKnot dengan `--block-private-networks --cookie-secure` di belakang Caddy TLS, Prometheus, dan dashboard Grafana bawaan).

## 6. Hardening Paket A & Batasan Tersisa

- `--cookie-secure` (`VERIKNOT_COOKIE_SECURE`): menambahkan atribut `Secure` pada cookie sesi di balik proxy HTTPS.
- Rate limit login (`POST /api/v1/auth/login`) kini dihitung **per-IP** (menggunakan `X-Forwarded-For` atau `ConnectInfo<SocketAddr>`).
- Batas ukuran body per rute: `2 MiB` untuk `/api/v1/import`, `512 KiB` untuk `/api/v1/flows/{id}/run` dan `/api/v1/flows/{id}/nodes/{node_id}/run`.
- **Audit Log**: seluruh operasi mutasi (flow, version restore, environment, alert, maintenance, incident, branding) dicatat di tabel `audit_logs` (`GET /api/v1/audit`).
- Belum tercakup: multi-user RBAC / scoped API keys dan pemblokiran jaringan untuk `cli_act`/`adapter_act`.
