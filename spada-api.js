/**
 * SPADA UPNYK API Wrapper (Session-Based)
 * 
 * Mengakses data e-Learning SPADA UPN "Veteran" Yogyakarta
 * melalui session-based authentication dan Moodle AJAX Service.
 * 
 * Catatan: WS Token API (`/webservice/rest/server.php`) DIBATASI oleh admin.
 * Maka kita menggunakan pendekatan session:
 *   1. Login via form → dapat MoodleSession cookie
 *   2. Panggil AJAX service `/lib/ajax/service.php` dengan sesskey
 *   3. Untuk data yang tidak tersedia via AJAX, parse halaman internal
 */

const fetch = require('node-fetch');
const https = require('https');

const BASE_URL = 'https://spada.upnyk.ac.id';
const httpsAgent = new https.Agent({ rejectUnauthorized: false });

class SpadaAPI {
    constructor() {
        this.cookies = {};
        this.sesskey = null;
        this.userId = null;
        this.fullname = null;
    }

    // ─── Cookie Management ───────────────────────────────────

    _parseCookies(response) {
        let raw = [];
        try { raw = response.headers.raw()['set-cookie'] || []; } catch (e) { }
        raw.forEach(c => {
            const [pair] = c.split(';');
            const eqIdx = pair.indexOf('=');
            if (eqIdx > -1) {
                this.cookies[pair.substring(0, eqIdx).trim()] = pair.substring(eqIdx + 1).trim();
            }
        });
    }

    _cookieString() {
        return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    }

    // ─── Authentication ──────────────────────────────────────

    /**
     * Login ke SPADA via form login Moodle
     * @param {string} username - NIM / username SPADA
     * @param {string} password - Password SPADA
     * @returns {Promise<Object>} User info {userId, sesskey, fullname}
     */
    async login(username, password) {
        // Step 1: Get login page & logintoken
        const loginPage = await fetch(`${BASE_URL}/login/index.php`, {
            agent: httpsAgent, redirect: 'manual'
        });
        this._parseCookies(loginPage);
        const loginHtml = await loginPage.text();

        const tokenMatch = loginHtml.match(/name="logintoken"\s+value="([^"]+)"/);
        if (!tokenMatch) {
            throw new Error('Login gagal: logintoken tidak ditemukan di halaman login');
        }

        // Step 2: Submit login form
        const submitRes = await fetch(`${BASE_URL}/login/index.php`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Cookie': this._cookieString(),
            },
            body: new URLSearchParams({
                logintoken: tokenMatch[1],
                username,
                password,
                anchor: '',
            }).toString(),
            agent: httpsAgent,
            redirect: 'manual',
        });
        this._parseCookies(submitRes);

        // Step 3: Follow redirects
        let redirectUrl = submitRes.headers.get('location');
        for (let i = 0; i < 5 && redirectUrl; i++) {
            const r = await fetch(redirectUrl, {
                headers: { 'Cookie': this._cookieString() },
                agent: httpsAgent,
                redirect: 'manual',
            });
            this._parseCookies(r);
            const next = r.headers.get('location');
            if (next && next !== redirectUrl) {
                redirectUrl = next;
            } else {
                break;
            }
        }

        // Step 4: Get sesskey and userId from dashboard
        const dashRes = await fetch(`${BASE_URL}/my/`, {
            headers: { 'Cookie': this._cookieString() },
            agent: httpsAgent,
        });
        const dashHtml = await dashRes.text();

        const loggedIn = dashHtml.includes('Keluar') || dashHtml.includes('logout');
        if (!loggedIn) {
            throw new Error('Login gagal: Credentials tidak valid atau akun terkunci');
        }

        const sesskeyMatch = dashHtml.match(/"sesskey"\s*:\s*"([^"]+)"/)
            || dashHtml.match(/sesskey=([a-zA-Z0-9]+)/);
        const userIdMatch = dashHtml.match(/data-userid="(\d+)"/);

        this.sesskey = sesskeyMatch ? sesskeyMatch[1] : null;
        this.userId = userIdMatch ? parseInt(userIdMatch[1]) : null;

        // Extract fullname
        const nameMatch = dashHtml.match(/data-fullname="([^"]+)"/);
        this.fullname = nameMatch ? nameMatch[1] : null;

        if (!this.sesskey || !this.userId) {
            throw new Error('Login gagal: sesskey atau userId tidak ditemukan');
        }

        console.log(`✅ Login berhasil! User: ${this.fullname || username} (ID: ${this.userId})`);

        return {
            userId: this.userId,
            sesskey: this.sesskey,
            fullname: this.fullname,
            sessionCookie: this.cookies.MoodleSession,
        };
    }

    /**
     * Set session secara manual (jika sudah punya cookie & sesskey)
     */
    setSession(moodleSession, sesskey, userId) {
        this.cookies.MoodleSession = moodleSession;
        this.sesskey = sesskey;
        this.userId = userId;
    }

    // ─── Core AJAX Call ──────────────────────────────────────

    /**
     * Memanggil Moodle AJAX Service
     * @param {string} methodname - Nama method AJAX Moodle
     * @param {Object} args - Argumen untuk method
     * @returns {Promise<any>} Response data
     */
    async ajaxCall(methodname, args = {}) {
        if (!this.sesskey) {
            throw new Error('Belum login! Panggil login() terlebih dahulu.');
        }

        const res = await fetch(
            `${BASE_URL}/lib/ajax/service.php?sesskey=${this.sesskey}&info=${methodname}`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Cookie': this._cookieString(),
                },
                body: JSON.stringify([{ index: 0, methodname, args }]),
                agent: httpsAgent,
            }
        );

        const result = await res.json();

        if (Array.isArray(result) && result[0]) {
            if (result[0].error) {
                const ex = result[0].exception || {};
                throw new Error(`AJAX Error [${ex.errorcode}]: ${ex.message}`);
            }
            return result[0].data;
        }

        return result;
    }

    /**
     * Fetch halaman internal Moodle dengan session
     * @param {string} path - Path relatif (misal: '/course/view.php?id=123')
     * @returns {Promise<string>} HTML content
     */
    async fetchPage(path) {
        const url = path.startsWith('http') ? path : `${BASE_URL}${path}`;
        const res = await fetch(url, {
            headers: { 'Cookie': this._cookieString() },
            agent: httpsAgent,
        });
        return res.text();
    }

    // ─── Session ─────────────────────────────────────────────

    /**
     * Cek sisa waktu session
     * @returns {Promise<Object>} {userid, timeremaining}
     */
    async getSessionTimeRemaining() {
        return this.ajaxCall('core_session_time_remaining');
    }

    // ─── Courses ─────────────────────────────────────────────

    /**
     * Mendapatkan daftar course yang dienrol
     * @param {string} classification - 'all' | 'inprogress' | 'past' | 'future'
     * @param {number} limit - Jumlah course (default: 0 = semua)
     * @param {number} offset - Offset pagination
     * @returns {Promise<Object>} {courses: [...], nextoffset: N}
     */
    async getCourses(classification = 'all', limit = 0, offset = 0) {
        return this.ajaxCall('core_course_get_enrolled_courses_by_timeline_classification', {
            classification,
            limit,
            offset,
        });
    }

    /**
     * Mendapatkan SEMUA course yang dienrol (auto-paginate)
     * @param {string} classification - 'all' | 'inprogress' | 'past' | 'future'
     * @returns {Promise<Array>} Array semua course
     */
    async getAllCourses(classification = 'all') {
        const allCourses = [];
        let offset = 0;
        const limit = 50;

        while (true) {
            const result = await this.getCourses(classification, limit, offset);
            if (result.courses && result.courses.length > 0) {
                allCourses.push(...result.courses);
                if (result.courses.length < limit) break;
                offset = result.nextoffset || (offset + limit);
            } else {
                break;
            }
        }

        return allCourses;
    }

    /**
     * Mendapatkan course yang baru-baru ini diakses
     * @param {number} limit - Jumlah course
     * @returns {Promise<Array>} Daftar recent courses
     */
    async getRecentCourses(limit = 10) {
        return this.ajaxCall('core_course_get_recent_courses', {
            userid: this.userId,
            limit,
        });
    }

    /**
     * Mendapatkan course yang di-star/favorite
     * @returns {Promise<Array>} Daftar starred courses
     */
    async getStarredCourses() {
        return this.ajaxCall('block_starredcourses_get_starred_courses');
    }

    /**
     * Mendapatkan konten/materi course (via page parsing)
     * Mengambil data dari halaman course view
     * @param {number} courseId - ID course
     * @returns {Promise<Array>} Daftar section dan modul
     */
    async getCourseContents(courseId) {
        const html = await this.fetchPage(`/course/view.php?id=${courseId}`);

        const sections = [];
        // Parse sections
        const sectionRegex = /<li[^>]*id="section-(\d+)"[^>]*>[\s\S]*?<\/li>/g;
        const sectionNameRegex = /<h3[^>]*class="sectionname[^"]*"[^>]*>([\s\S]*?)<\/h3>/;
        const activityRegex = /<li[^>]*class="activity\s+([^\s"]+)[^"]*"[^>]*id="module-(\d+)"[\s\S]*?<span[^>]*class="instancename"[^>]*>([\s\S]*?)<\/span>/g;

        // Simpler approach: extract course module data from M.cfg or page content
        const moduleDataMatch = html.match(/"cmid":(\d+)/g);

        // Parse activity names and types
        const activities = [];
        let match;
        const actRegex2 = /id="module-(\d+)"[\s\S]*?class="activity\s+(\w+)[\s\S]*?class="instancename"[^>]*>(.*?)<(?:span class="accesshide"|\/span)/g;

        while ((match = actRegex2.exec(html)) !== null) {
            activities.push({
                cmid: parseInt(match[1]),
                type: match[2],
                name: match[3].replace(/<[^>]*>/g, '').trim(),
            });
        }

        // Extract section names
        const secNameRegex = /data-sectionid="(\d+)"[\s\S]*?class="sectionname[^"]*"[^>]*>[\s\S]*?<a[^>]*>(.*?)<\/a>/g;
        const sectionMap = {};
        while ((match = secNameRegex.exec(html)) !== null) {
            sectionMap[match[1]] = match[2].replace(/<[^>]*>/g, '').trim();
        }

        return {
            courseId,
            activities,
            sectionNames: sectionMap,
            totalActivities: activities.length,
        };
    }

    // ─── Recently Accessed Items ─────────────────────────────

    /**
     * Mendapatkan item yang baru-baru ini diakses (assignments, resources, dll)
     * @returns {Promise<Array>} Daftar recent items
     */
    async getRecentlyAccessedItems() {
        return this.ajaxCall('block_recentlyaccesseditems_get_recent_items');
    }

    // ─── Calendar / Events ───────────────────────────────────

    /**
     * Mendapatkan upcoming events
     * @param {number} limit - Jumlah events
     * @returns {Promise<Object>} {events: [...]}
     */
    async getUpcomingEvents(limit = 20) {
        return this.ajaxCall('core_calendar_get_action_events_by_timesort', {
            timesortfrom: Math.floor(Date.now() / 1000),
            limitnum: limit,
        });
    }

    /**
     * Mendapatkan calendar view bulanan
     * @param {number} year - Tahun
     * @param {number} month - Bulan (1-12)
     * @returns {Promise<Object>} Calendar data
     */
    async getCalendarMonthly(year, month) {
        return this.ajaxCall('core_calendar_get_calendar_monthly_view', {
            year,
            month,
        });
    }

    /**
     * Mendapatkan calendar upcoming view
     * @returns {Promise<Object>} Upcoming events view
     */
    async getCalendarUpcoming() {
        return this.ajaxCall('core_calendar_get_calendar_upcoming_view');
    }

    // ─── Notifications ───────────────────────────────────────

    /**
     * Mendapatkan notifikasi
     * @param {number} limit - Jumlah notifikasi
     * @returns {Promise<Object>} {notifications: [...], unreadcount: N}
     */
    async getNotifications(limit = 20) {
        return this.ajaxCall('message_popup_get_popup_notifications', {
            useridto: this.userId,
            limit,
        });
    }

    /**
     * Mendapatkan jumlah notifikasi yang belum dibaca
     * @returns {Promise<number>} Jumlah unread
     */
    async getUnreadNotificationCount() {
        return this.ajaxCall('message_popup_get_unread_popup_notification_count', {
            useridto: this.userId,
        });
    }

    // ─── User Preferences ────────────────────────────────────

    /**
     * Mendapatkan preferensi user
     * @returns {Promise<Object>} {preferences: [...]}
     */
    async getUserPreferences() {
        return this.ajaxCall('core_user_get_user_preferences');
    }

    // ─── Course Activities (via Page Parsing) ────────────────

    /**
     * Mendapatkan daftar assignments dari course (via halaman)
     * @param {number} courseId - ID course
     * @returns {Promise<Array>} Daftar assignment
     */
    async getAssignments(courseId) {
        const html = await this.fetchPage(`/mod/assign/index.php?id=${courseId}`);

        const assignments = [];
        // Parse assignment table — look for rows with /mod/assign/view.php links
        const rowRegex = /<tr[^>]*>[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>[\s\S]*?<td[^>]*>[\s\S]*?<a[^>]*href="([^"]*mod\/assign\/view\.php\?id=(\d+))"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/td>[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/g;

        let match;
        while ((match = rowRegex.exec(html)) !== null) {
            assignments.push({
                section: match[1].replace(/<[^>]*>/g, '').trim(),
                cmid: parseInt(match[3]),
                url: match[2],
                name: match[4].replace(/<[^>]*>/g, '').trim(),
                dueDate: match[5].replace(/<[^>]*>/g, '').trim(),
                submissionStatus: match[6].replace(/<[^>]*>/g, '').trim(),
            });
        }

        // Fallback: only match links specifically to /mod/assign/view.php
        if (assignments.length === 0) {
            const linkRegex = /mod\/assign\/view\.php\?id=(\d+)"[^>]*>([\s\S]*?)<\/a>/g;
            while ((match = linkRegex.exec(html)) !== null) {
                const name = match[2].replace(/<[^>]*>/g, '').trim();
                if (name && !name.includes('class=')) {
                    assignments.push({
                        cmid: parseInt(match[1]),
                        name,
                        url: `${BASE_URL}/mod/assign/view.php?id=${match[1]}`,
                    });
                }
            }
        }

        return assignments;
    }

    /**
     * Mendapatkan detail sebuah assignment
     * @param {number} cmid - Course Module ID dari assignment
     * @returns {Promise<Object>} Detail assignment
     */
    async getAssignmentDetail(cmid) {
        const html = await this.fetchPage(`/mod/assign/view.php?id=${cmid}`);

        const result = { cmid };

        // Title
        const titleMatch = html.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || html.match(/<title>([\s\S]*?)<\/title>/);
        result.title = titleMatch ? titleMatch[1].replace(/<[^>]*>/g, '').trim() : 'Unknown';

        // Due date
        const dueMatch = html.match(/Batas waktu[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/)
            || html.match(/Due date[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/);
        result.dueDate = dueMatch ? dueMatch[1].replace(/<[^>]*>/g, '').trim() : null;

        // Submission status
        const statusMatch = html.match(/Status pengumpulan[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/)
            || html.match(/Submission status[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/);
        result.submissionStatus = statusMatch ? statusMatch[1].replace(/<[^>]*>/g, '').trim() : null;

        // Grading status
        const gradeStatusMatch = html.match(/Status penilaian[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/)
            || html.match(/Grading status[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/);
        result.gradingStatus = gradeStatusMatch ? gradeStatusMatch[1].replace(/<[^>]*>/g, '').trim() : null;

        // Grade
        const gradeMatch = html.match(/Nilai[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/)
            || html.match(/Grade[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/);
        result.grade = gradeMatch ? gradeMatch[1].replace(/<[^>]*>/g, '').trim() : null;

        // Description
        const descMatch = html.match(/class="no-overflow"[^>]*>([\s\S]*?)<\/div>/);
        result.description = descMatch ? descMatch[1].replace(/<[^>]*>/g, '').trim().substring(0, 500) : null;

        return result;
    }

    /**
     * Mendapatkan daftar quiz dari course (via halaman)
     * @param {number} courseId - ID course
     * @returns {Promise<Array>} Daftar quiz
     */
    async getQuizzes(courseId) {
        const html = await this.fetchPage(`/mod/quiz/index.php?id=${courseId}`);

        const quizzes = [];
        const linkRegex = /view\.php\?id=(\d+)"[^>]*>([\s\S]*?)<\/a>/g;
        let match;
        while ((match = linkRegex.exec(html)) !== null) {
            const name = match[2].replace(/<[^>]*>/g, '').trim();
            if (name && name.length > 1) {
                quizzes.push({
                    cmid: parseInt(match[1]),
                    name,
                    url: `${BASE_URL}/mod/quiz/view.php?id=${match[1]}`,
                });
            }
        }
        return quizzes;
    }

    /**
     * Mendapatkan tabel nilai/grades dari course (via halaman)
     * @param {number} courseId - ID course
     * @returns {Promise<Array>} Array grade items
     */
    async getGrades(courseId) {
        const html = await this.fetchPage(`/grade/report/user/index.php?id=${courseId}`);

        const grades = [];
        // Parse grade table rows
        const rowRegex = /<tr[^>]*class="[^"]*"[^>]*>[\s\S]*?class="column-itemname"[^>]*>([\s\S]*?)<\/th>[\s\S]*?class="column-grade"[^>]*>([\s\S]*?)<\/td>/g;
        let match;
        while ((match = rowRegex.exec(html)) !== null) {
            const name = match[1].replace(/<[^>]*>/g, '').trim();
            const grade = match[2].replace(/<[^>]*>/g, '').trim();
            if (name) {
                grades.push({ name, grade: grade || '-' });
            }
        }

        // Fallback: look for any grade content
        if (grades.length === 0) {
            const simpleGradeRegex = /gradeitem[\s\S]*?>([\s\S]*?)<[\s\S]*?grade[\s\S]*?>([\s\S]*?)</g;
            while ((match = simpleGradeRegex.exec(html)) !== null) {
                grades.push({
                    name: match[1].replace(/<[^>]*>/g, '').trim(),
                    grade: match[2].replace(/<[^>]*>/g, '').trim(),
                });
            }
        }

        return grades;
    }

    /**
     * Mendapatkan profil user dari halaman
     * @returns {Promise<Object>} User profile data
     */
    async getUserProfile() {
        const html = await this.fetchPage(`/user/profile.php?id=${this.userId}`);

        const profile = { userId: this.userId };

        // Fullname
        const nameMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
        profile.fullname = nameMatch ? nameMatch[1].replace(/<[^>]*>/g, '').trim() : null;

        // Email
        const emailMatch = html.match(/mailto:([^"]+)"/);
        profile.email = emailMatch ? emailMatch[1] : null;

        // Profile sections
        const dtRegex = /<dt>([\s\S]*?)<\/dt>[\s\S]*?<dd>([\s\S]*?)<\/dd>/g;
        let match;
        profile.details = {};
        while ((match = dtRegex.exec(html)) !== null) {
            const key = match[1].replace(/<[^>]*>/g, '').trim();
            const val = match[2].replace(/<[^>]*>/g, '').trim();
            if (key) profile.details[key] = val;
        }

        return profile;
    }

    // ─── Attendance ──────────────────────────────────────────

    /**
     * Mendapatkan ringkasan attendance dari SEMUA course (via halaman)
     * @returns {Promise<Object>} {attendances: [...], averagePercentage}
     */
    async getAttendanceSummary() {
        // First, find any attendance module to get the correct CMID
        // We need to check a course's page for attendance links
        const courses = await this.getRecentCourses(5);
        let attendanceCmid = null;

        for (const course of courses) {
            const courseHtml = await this.fetchPage(`/course/view.php?id=${course.id}`);
            const attLinkMatch = courseHtml.match(/mod\/attendance\/view\.php\?id=(\d+)/);
            if (attLinkMatch) {
                attendanceCmid = attLinkMatch[1];
                break;
            }
        }

        // If not found in recent courses, scan more
        if (!attendanceCmid) {
            const allCourses = await this.getAllCourses('all');
            for (const course of allCourses) {
                const courseHtml = await this.fetchPage(`/course/view.php?id=${course.id}`);
                const attLinkMatch = courseHtml.match(/mod\/attendance\/view\.php\?id=(\d+)/);
                if (attLinkMatch) {
                    attendanceCmid = attLinkMatch[1];
                    break;
                }
            }
        }

        if (!attendanceCmid) {
            return { attendances: [], averagePercentage: null, message: 'Tidak ada modul attendance yang ditemukan.' };
        }

        // mode=1 = all sessions across all courses
        const html = await this.fetchPage(`/mod/attendance/view.php?id=${attendanceCmid}&mode=1`);

        const attendances = [];
        // Parse the table: Course | Attendance Name | Sessions | Points | Percentage
        const tableMatch = html.match(/<table[\s\S]*?class="[^"]*generaltable[^"]*"[\s\S]*?<\/table>/i);
        if (tableMatch) {
            const rowRegex = /<tr[^>]*>[\s\S]*?<\/tr>/gi;
            const rows = tableMatch[0].match(rowRegex) || [];

            for (const row of rows) {
                const cells = row.match(/<td[^>]*>([\s\S]*?)<\/td>/gi);
                if (cells && cells.length >= 5) {
                    const course = cells[0].replace(/<[^>]*>/g, '').replace(/&[^;]+;/g, ' ').trim();
                    const name = cells[1].replace(/<[^>]*>/g, '').replace(/&[^;]+;/g, ' ').trim();
                    const sessions = parseInt(cells[2].replace(/<[^>]*>/g, '').trim()) || 0;
                    const points = cells[3].replace(/<[^>]*>/g, '').trim();
                    const percentage = cells[4].replace(/<[^>]*>/g, '').trim();

                    if (course && course !== 'Average attendance') {
                        attendances.push({ course, name, sessions, points, percentage });
                    }
                }
            }
        }

        // Get average from last row
        const avgMatch = html.match(/Average attendance[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/);
        const averagePercentage = avgMatch ? avgMatch[1].replace(/<[^>]*>/g, '').trim() : null;

        return { attendances, total: attendances.length, averagePercentage };
    }

    /**
     * Mendapatkan attendance detail per-session untuk course tertentu (via halaman)
     * @param {number} courseId - ID course
     * @returns {Promise<Object>} {sessions: [...], summary: {...}}
     */
    async getCourseAttendance(courseId) {
        // Find attendance CMID from course page
        const courseHtml = await this.fetchPage(`/course/view.php?id=${courseId}`);
        const attLinkMatch = courseHtml.match(/mod\/attendance\/view\.php\?id=(\d+)/);

        if (!attLinkMatch) {
            return { sessions: [], summary: null, message: 'Tidak ada modul attendance di course ini.' };
        }

        const attendanceCmid = attLinkMatch[1];

        // mode=2 = current course sessions, view=5 = show all
        const html = await this.fetchPage(
            `/mod/attendance/view.php?id=${attendanceCmid}&mode=2&view=5`
        );

        const sessions = [];
        // Parse session table: Date | Session/Description | Status | Points | Remarks
        const tableRegex = /<table[\s\S]*?<\/table>/gi;
        const tables = html.match(tableRegex) || [];

        for (const table of tables) {
            if (!table.includes('Date') && !table.includes('Status')) continue;

            const rowRegex = /<tr[^>]*>[\s\S]*?<\/tr>/gi;
            const rows = table.match(rowRegex) || [];

            for (const row of rows) {
                // Skip header rows
                if (row.includes('<th')) continue;

                const cells = row.match(/<td[^>]*>([\s\S]*?)<\/td>/gi);
                if (cells && cells.length >= 3) {
                    const date = cells[0].replace(/<[^>]*>/g, '').replace(/&[^;]+;/g, ' ').trim();
                    const description = cells.length >= 4
                        ? cells[1].replace(/<[^>]*>/g, '').replace(/&[^;]+;/g, ' ').trim()
                        : '';
                    const statusIdx = cells.length >= 4 ? 2 : 1;
                    const status = cells[statusIdx]
                        ? cells[statusIdx].replace(/<[^>]*>/g, '').replace(/&[^;]+;/g, ' ').trim()
                        : '';
                    const points = cells[statusIdx + 1]
                        ? cells[statusIdx + 1].replace(/<[^>]*>/g, '').replace(/&[^;]+;/g, ' ').trim()
                        : '';
                    const remarks = cells[statusIdx + 2]
                        ? cells[statusIdx + 2].replace(/<[^>]*>/g, '').replace(/&[^;]+;/g, ' ').trim()
                        : '';

                    if (date && date.toLowerCase() !== 'date') {
                        sessions.push({ date, description, status, points, remarks });
                    }
                }
            }
        }

        // Parse summary stats
        const summary = {};
        const takenMatch = html.match(/Taken sessions[:\s]*[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/);
        const pointsMatch = html.match(/Points over taken[:\s]*[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/);
        const percentMatch = html.match(/Percentage over taken[:\s]*[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/);

        if (takenMatch) summary.takenSessions = takenMatch[1].replace(/<[^>]*>/g, '').trim();
        if (pointsMatch) summary.points = pointsMatch[1].replace(/<[^>]*>/g, '').trim();
        if (percentMatch) summary.percentage = percentMatch[1].replace(/<[^>]*>/g, '').trim();

        return { courseId, attendanceCmid: parseInt(attendanceCmid), sessions, summary };
    }

    // ─── File Download ───────────────────────────────────────

    /**
     * Download file dari Moodle menggunakan session
     * @param {string} fileUrl - URL file dari Moodle
     * @returns {Promise<Buffer>} File content
     */
    async downloadFile(fileUrl) {
        const res = await fetch(fileUrl, {
            headers: { 'Cookie': this._cookieString() },
            agent: httpsAgent,
        });
        return res.buffer();
    }

    /**
     * Mendapatkan URL file yang bisa didownload (dengan session cookie info)
     * @param {string} fileUrl - URL file asli
     * @returns {Object} {url, headers} untuk download
     */
    getDownloadInfo(fileUrl) {
        return {
            url: fileUrl,
            headers: { 'Cookie': this._cookieString() },
        };
    }
}

module.exports = SpadaAPI;
