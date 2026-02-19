---
title: SPADA UPNYK API
emoji: 🎓
colorFrom: blue
colorTo: purple
sdk: docker
app_port: 7860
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

## Deploy di HuggingFace Spaces

1. Buat Space baru (Docker SDK)
2. Push semua file ke Space repository
3. Swagger UI otomatis tersedia di root URL

## Run Locally

```bash
npm install
npm start
# Server berjalan di http://localhost:7860
```
