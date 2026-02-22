---
title: SPADA UPNYK API
emoji: 🎓
colorFrom: blue
colorTo: purple
sdk: docker
app_port: 2308
pinned: false
---

# SPADA UPNYK API

REST API untuk mengakses data e-Learning **SPADA UPN "Veteran" Yogyakarta** (Moodle LMS) tanpa scraping.

## Fitur

- 🔐 **Authentication** — Login dengan credentials SPADA
- 📚 **Courses** — Daftar matakuliah, konten, progress
- 📝 **Assignments** — Daftar tugas, deadline, status submission
- 📊 **Grades** — Tabel nilai per course
- 📅 **Calendar** — Upcoming events & monthly view
- 🔔 **Notifications** — Daftar & unread count
- 👤 **Profile** — Profil dan preferensi user

## Cara Penggunaan

1. Login via `POST /api/login` dengan `{ username, password }`
2. Copy `token` dari response
3. Gunakan token di header: `Authorization: Bearer <token>`
4. Akses semua endpoint lainnya

## Deploy di HuggingFace Spaces / Coolify

Aplikasi ini menggunakan Docker dan mengekspos port `2308`.

1. Untuk **Coolify**: Deploy sebagai Docker image / buildpack, bind service ke port `2308`.
2. Untuk **HuggingFace Space**: otomatis menggunakan `Dockerfile`.

## Run Locally

```bash
npm install
npm start
# Server berjalan di http://localhost:2308
```
