/**
 * SPADA UPNYK REST API Server
 * 
 * Express.js server yang meng-expose SPADA Moodle API
 * dengan Swagger UI documentation.
 * 
 * Flow: POST /api/login → dapat token → gunakan token di header untuk semua endpoint lain
 */

const express = require('express');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const crypto = require('crypto');
const SpadaAPI = require('./spada-api');

const app = express();
const PORT = process.env.PORT || 7860;

// ── Middleware ────────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Session Store ────────────────────────────────────────
// In-memory store for authenticated sessions
const sessions = new Map();
const SESSION_TIMEOUT = 2 * 60 * 60 * 1000; // 2 hours

function createSession(spadaApi) {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, {
        api: spadaApi,
        createdAt: Date.now(),
        lastUsed: Date.now(),
    });
    return token;
}

function getSession(token) {
    const session = sessions.get(token);
    if (!session) return null;
    if (Date.now() - session.lastUsed > SESSION_TIMEOUT) {
        sessions.delete(token);
        return null;
    }
    session.lastUsed = Date.now();
    return session;
}

// Cleanup expired sessions periodically
setInterval(() => {
    const now = Date.now();
    for (const [token, session] of sessions) {
        if (now - session.lastUsed > SESSION_TIMEOUT) {
            sessions.delete(token);
        }
    }
}, 10 * 60 * 1000); // Every 10 minutes

// ── Auth Middleware ──────────────────────────────────────
function requireAuth(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            success: false,
            error: 'Unauthorized',
            message: 'Token diperlukan. Login terlebih dahulu via POST /api/login untuk mendapatkan token.',
        });
    }

    const token = authHeader.substring(7);
    const session = getSession(token);
    if (!session) {
        return res.status(401).json({
            success: false,
            error: 'Token expired or invalid',
            message: 'Token tidak valid atau sudah expired. Silakan login ulang.',
        });
    }

    req.spadaApi = session.api;
    next();
}

// ── Response Helpers ─────────────────────────────────────
function ok(res, data) {
    return res.json({ success: true, data });
}

function fail(res, message, status = 500) {
    return res.status(status).json({ success: false, error: message });
}

// ── Swagger Document ─────────────────────────────────────
const swaggerDocument = {
    openapi: '3.0.0',
    info: {
        title: 'SPADA UPNYK API',
        version: '1.0.0',
        description: 'REST API untuk mengakses data e-Learning **SPADA UPN "Veteran" Yogyakarta** (Moodle LMS). \n\n' +
            '### Cara Penggunaan:\n' +
            '1. **Login** terlebih dahulu via `POST /api/login` dengan username & password SPADA\n' +
            '2. **Copy token** yang dikembalikan\n' +
            '3. Klik tombol **Authorize** 🔓 di atas, masukkan: `Bearer <token>`\n' +
            '4. Semua endpoint lain sekarang bisa diakses\n\n' +
            '> Token berlaku selama **2 jam** setelah terakhir digunakan.',
    },
    servers: [
        { url: '/', description: '/ - Current server' },
    ],
    tags: [
        { name: 'Auth', description: 'Authentication — login untuk mendapatkan token' },
        { name: 'Courses', description: 'Matakuliah yang dienrol' },
        { name: 'Course Content', description: 'Konten, materi, dan aktivitas dalam course' },
        { name: 'Assignments', description: 'Tugas-tugas dan status pengumpulan' },
        { name: 'Grades', description: 'Nilai/grade report' },
        { name: 'Attendance', description: 'Presensi / kehadiran mahasiswa' },
        { name: 'Calendar', description: 'Kalender dan events' },
        { name: 'Notifications', description: 'Notifikasi' },
        { name: 'User', description: 'Profil dan preferensi user' },
    ],
    paths: {
        '/api/login': {
            post: {
                tags: ['Auth'],
                summary: 'Login ke SPADA',
                description: 'Login menggunakan credentials SPADA UPNYK. Mengembalikan token Bearer untuk digunakan di endpoint lain.',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['username', 'password'],
                                properties: {
                                    username: { type: 'string', description: 'NIM / Username SPADA', example: '123220001' },
                                    password: { type: 'string', description: 'Password SPADA', example: 'your_password' },
                                },
                            },
                        },
                    },
                },
                responses: {
                    200: {
                        description: 'Login berhasil',
                        content: {
                            'application/json': {
                                schema: {
                                    type: 'object',
                                    properties: {
                                        success: { type: 'boolean', example: true },
                                        data: {
                                            type: 'object',
                                            properties: {
                                                token: { type: 'string', description: 'Bearer token untuk auth' },
                                                userId: { type: 'integer' },
                                                fullname: { type: 'string' },
                                                message: { type: 'string' },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                    401: { description: 'Login gagal — credentials salah' },
                },
            },
        },
        '/api/courses': {
            get: {
                tags: ['Courses'],
                summary: 'Semua course yang dienrol',
                description: 'Mendapatkan daftar semua matakuliah yang dienrol beserta progress.',
                security: [{ BearerAuth: [] }],
                parameters: [
                    {
                        name: 'classification',
                        in: 'query',
                        schema: { type: 'string', enum: ['all', 'inprogress', 'past', 'future'], default: 'all' },
                        description: 'Filter berdasarkan status',
                    },
                ],
                responses: { 200: { description: 'Daftar course' }, 401: { description: 'Unauthorized' } },
            },
        },
        '/api/courses/recent': {
            get: {
                tags: ['Courses'],
                summary: 'Course yang baru diakses',
                security: [{ BearerAuth: [] }],
                parameters: [
                    { name: 'limit', in: 'query', schema: { type: 'integer', default: 10 }, description: 'Jumlah course' },
                ],
                responses: { 200: { description: 'Recent courses' } },
            },
        },
        '/api/courses/starred': {
            get: {
                tags: ['Courses'],
                summary: 'Course yang di-star/favorit',
                security: [{ BearerAuth: [] }],
                responses: { 200: { description: 'Starred courses' } },
            },
        },
        '/api/courses/{courseId}/contents': {
            get: {
                tags: ['Course Content'],
                summary: 'Konten/materi course',
                description: 'Mendapatkan daftar section dan aktivitas (assign, quiz, resource, url, dll) dalam course.',
                security: [{ BearerAuth: [] }],
                parameters: [
                    { name: 'courseId', in: 'path', required: true, schema: { type: 'integer' }, description: 'ID Course' },
                ],
                responses: { 200: { description: 'Course contents' } },
            },
        },
        '/api/courses/{courseId}/assignments': {
            get: {
                tags: ['Assignments'],
                summary: 'Daftar tugas dalam course',
                description: 'Mendapatkan semua assignment beserta deadline dan status submission.',
                security: [{ BearerAuth: [] }],
                parameters: [
                    { name: 'courseId', in: 'path', required: true, schema: { type: 'integer' }, description: 'ID Course' },
                ],
                responses: { 200: { description: 'Daftar assignments' } },
            },
        },
        '/api/assignments/{cmid}': {
            get: {
                tags: ['Assignments'],
                summary: 'Detail sebuah assignment',
                description: 'Mendapatkan detail assignment: judul, deadline, status submission, nilai, deskripsi.',
                security: [{ BearerAuth: [] }],
                parameters: [
                    { name: 'cmid', in: 'path', required: true, schema: { type: 'integer' }, description: 'Course Module ID' },
                ],
                responses: { 200: { description: 'Detail assignment' } },
            },
        },
        '/api/courses/{courseId}/grades': {
            get: {
                tags: ['Grades'],
                summary: 'Tabel nilai course',
                description: 'Mendapatkan grade report dari sebuah course.',
                security: [{ BearerAuth: [] }],
                parameters: [
                    { name: 'courseId', in: 'path', required: true, schema: { type: 'integer' }, description: 'ID Course' },
                ],
                responses: { 200: { description: 'Grade items' } },
            },
        },
        '/api/courses/{courseId}/quizzes': {
            get: {
                tags: ['Course Content'],
                summary: 'Daftar quiz dalam course',
                security: [{ BearerAuth: [] }],
                parameters: [
                    { name: 'courseId', in: 'path', required: true, schema: { type: 'integer' }, description: 'ID Course' },
                ],
                responses: { 200: { description: 'Quiz list' } },
            },
        },
        '/api/calendar/upcoming': {
            get: {
                tags: ['Calendar'],
                summary: 'Upcoming events',
                description: 'Mendapatkan event/deadline yang akan datang.',
                security: [{ BearerAuth: [] }],
                parameters: [
                    { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 }, description: 'Jumlah events' },
                ],
                responses: { 200: { description: 'Upcoming events' } },
            },
        },
        '/api/calendar/monthly': {
            get: {
                tags: ['Calendar'],
                summary: 'Calendar bulanan',
                security: [{ BearerAuth: [] }],
                parameters: [
                    { name: 'year', in: 'query', schema: { type: 'integer' }, description: 'Tahun (default: sekarang)' },
                    { name: 'month', in: 'query', schema: { type: 'integer' }, description: 'Bulan 1-12 (default: sekarang)' },
                ],
                responses: { 200: { description: 'Monthly calendar view' } },
            },
        },
        '/api/notifications': {
            get: {
                tags: ['Notifications'],
                summary: 'Daftar notifikasi',
                security: [{ BearerAuth: [] }],
                parameters: [
                    { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 }, description: 'Jumlah notifikasi' },
                ],
                responses: { 200: { description: 'Notifications' } },
            },
        },
        '/api/notifications/unread': {
            get: {
                tags: ['Notifications'],
                summary: 'Jumlah notifikasi belum dibaca',
                security: [{ BearerAuth: [] }],
                responses: { 200: { description: 'Unread count' } },
            },
        },
        '/api/user/profile': {
            get: {
                tags: ['User'],
                summary: 'Profil user',
                security: [{ BearerAuth: [] }],
                responses: { 200: { description: 'User profile' } },
            },
        },
        '/api/user/preferences': {
            get: {
                tags: ['User'],
                summary: 'Preferensi user',
                security: [{ BearerAuth: [] }],
                responses: { 200: { description: 'User preferences' } },
            },
        },
        '/api/recent-items': {
            get: {
                tags: ['Course Content'],
                summary: 'Item yang baru diakses',
                description: 'Mendapatkan assignments, resources, dll yang baru-baru ini diakses.',
                security: [{ BearerAuth: [] }],
                responses: { 200: { description: 'Recent items' } },
            },
        },
        '/api/session': {
            get: {
                tags: ['Auth'],
                summary: 'Cek status session',
                description: 'Mengecek apakah session masih valid dan sisa waktu session.',
                security: [{ BearerAuth: [] }],
                responses: { 200: { description: 'Session status' } },
            },
        },
        '/api/attendance/summary': {
            get: {
                tags: ['Attendance'],
                summary: 'Ringkasan attendance semua course',
                description: 'Mendapatkan rekap presensi dari semua course beserta persentase kehadiran dan rata-rata.',
                security: [{ BearerAuth: [] }],
                responses: { 200: { description: 'Attendance summary' } },
            },
        },
        '/api/courses/{courseId}/attendance': {
            get: {
                tags: ['Attendance'],
                summary: 'Detail attendance per course',
                description: 'Mendapatkan detail presensi per-session dalam suatu course (tanggal, status, poin, keterangan).',
                security: [{ BearerAuth: [] }],
                parameters: [
                    { name: 'courseId', in: 'path', required: true, schema: { type: 'integer' }, description: 'ID Course' },
                ],
                responses: { 200: { description: 'Course attendance detail' } },
            },
        },
    },
    components: {
        securitySchemes: {
            BearerAuth: {
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'token',
                description: 'Token dari POST /api/login. Masukkan token tanpa prefix "Bearer".',
            },
        },
    },
};

// ── Swagger UI with Custom Dark Theme ────────────────────
const swaggerOptions = {
    customCss: `
        /* Dark theme inspired by the screenshot */
        body { background: #1a1a2e !important; }
        .swagger-ui { background: #1a1a2e !important; color: #e0e0e0 !important; }
        .swagger-ui .topbar { display: none; }
        
        /* Info section */
        .swagger-ui .info { margin: 30px 0; }
        .swagger-ui .info .title { color: #ffffff !important; font-size: 2.2em !important; }
        .swagger-ui .info .description { color: #c0c0c0 !important; }
        .swagger-ui .info .description p { color: #c0c0c0 !important; }
        .swagger-ui .info .description code { background: #2d2d4a; color: #64ffda; padding: 2px 6px; border-radius: 4px; }
        .swagger-ui .info .description h3 { color: #64b5f6 !important; }
        .swagger-ui .info .description blockquote { border-left: 4px solid #64ffda; background: rgba(100,255,218,0.05); padding: 8px 16px; border-radius: 4px; }
        
        /* Version badge */
        .swagger-ui .info .title small { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%) !important; padding: 4px 12px !important; border-radius: 12px !important; }
        .swagger-ui .info .title small pre { color: #fff !important; }

        /* Scheme container */
        .swagger-ui .scheme-container { background: #16213e !important; border: 1px solid #2d3561 !important; box-shadow: 0 2px 8px rgba(0,0,0,0.3) !important; border-radius: 8px !important; }
        .swagger-ui .scheme-container .schemes>label { color: #b0b0b0 !important; }
        
        /* Tags */
        .swagger-ui .opblock-tag { color: #ffffff !important; border-bottom: 1px solid #2d3561 !important; }
        .swagger-ui .opblock-tag:hover { background: rgba(100,255,218,0.03) !important; }
        .swagger-ui .opblock-tag small { color: #8888aa !important; }
        
        /* Operation blocks - GET */
        .swagger-ui .opblock.opblock-get { background: rgba(33,150,243,0.08) !important; border-color: #1976d2 !important; }
        .swagger-ui .opblock.opblock-get .opblock-summary-method { background: #1976d2 !important; }
        .swagger-ui .opblock.opblock-get .opblock-summary { border-color: #1976d2 !important; }
        
        /* Operation blocks - POST */
        .swagger-ui .opblock.opblock-post { background: rgba(76,175,80,0.08) !important; border-color: #388e3c !important; }
        .swagger-ui .opblock.opblock-post .opblock-summary-method { background: #388e3c !important; }
        .swagger-ui .opblock.opblock-post .opblock-summary { border-color: #388e3c !important; }
        
        /* Operation blocks common */
        .swagger-ui .opblock .opblock-summary-path { color: #e0e0e0 !important; }
        .swagger-ui .opblock .opblock-summary-description { color: #9e9e9e !important; }
        .swagger-ui .opblock .opblock-section-header { background: rgba(0,0,0,0.2) !important; box-shadow: none !important; }
        .swagger-ui .opblock .opblock-section-header h4 { color: #e0e0e0 !important; }
        .swagger-ui .opblock .opblock-body { background: transparent !important; }
        .swagger-ui .opblock .opblock-description-wrapper p { color: #b0b0b0 !important; }
        
        /* Parameters */
        .swagger-ui .parameters-col_description { color: #b0b0b0 !important; }
        .swagger-ui .parameter__name { color: #e0e0e0 !important; }
        .swagger-ui .parameter__type { color: #64b5f6 !important; }
        .swagger-ui table thead tr td, .swagger-ui table thead tr th { color: #b0b0b0 !important; border-bottom-color: #2d3561 !important; }
        .swagger-ui .response-col_status { color: #e0e0e0 !important; }
        .swagger-ui .response-col_description { color: #b0b0b0 !important; }
        
        /* Input fields */
        .swagger-ui input[type=text], .swagger-ui textarea, .swagger-ui select { 
            background: #16213e !important; color: #e0e0e0 !important; 
            border: 1px solid #2d3561 !important; border-radius: 4px !important;
        }
        
        /* Buttons */
        .swagger-ui .btn.execute { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%) !important; border: none !important; border-radius: 6px !important; }
        .swagger-ui .btn.authorize { 
            color: #64ffda !important; border-color: #64ffda !important; 
            border-radius: 6px !important; background: transparent !important;
        }
        .swagger-ui .btn.authorize svg { fill: #64ffda !important; }
        .swagger-ui .btn { border-radius: 4px !important; }
        .swagger-ui .btn-group .btn { border-radius: 4px !important; }
        
        /* Models */
        .swagger-ui .model-box { background: #16213e !important; }
        .swagger-ui .model { color: #e0e0e0 !important; }
        .swagger-ui .model-title { color: #e0e0e0 !important; }
        .swagger-ui .prop-type { color: #64b5f6 !important; }
        
        /* Responses */
        .swagger-ui .responses-inner { background: transparent !important; }
        .swagger-ui .response { border-color: #2d3561 !important; }
        .swagger-ui .microlight { background: #0f0f2e !important; color: #64ffda !important; border-radius: 6px !important; }
        
        /* Scrollbar */
        .swagger-ui ::-webkit-scrollbar { width: 8px; }
        .swagger-ui ::-webkit-scrollbar-track { background: #1a1a2e; }
        .swagger-ui ::-webkit-scrollbar-thumb { background: #2d3561; border-radius: 4px; }
        
        /* Auth dialog */
        .swagger-ui .dialog-ux .modal-ux { background: #16213e !important; border: 1px solid #2d3561 !important; }
        .swagger-ui .dialog-ux .modal-ux-header h3 { color: #e0e0e0 !important; }
        .swagger-ui .dialog-ux .modal-ux-content p { color: #b0b0b0 !important; }
        .swagger-ui .dialog-ux .modal-ux-header { border-bottom-color: #2d3561 !important; }
        .swagger-ui .dialog-ux .backdrop-ux { background: rgba(0,0,0,0.7) !important; }
        
        /* Lock icon */
        .swagger-ui .authorization__btn svg { fill: #64ffda !important; }
        .swagger-ui .locked svg { fill: #ff9800 !important; }
        
        /* Try it out */
        .swagger-ui .try-out__btn { border-color: #64b5f6 !important; color: #64b5f6 !important; }
        
        /* Loading */
        .swagger-ui .loading-container .loading::after { color: #64b5f6 !important; }
        
        /* JSON highlight */
        .swagger-ui .highlight-code .microlight { font-size: 13px !important; }
        
        /* Links */
        .swagger-ui a { color: #64b5f6 !important; }
        
        /* Markdown description tables */
        .swagger-ui .markdown table { border-collapse: collapse; }
        .swagger-ui .markdown table td, .swagger-ui .markdown table th { border: 1px solid #2d3561; padding: 6px 12px; }
        .swagger-ui .markdown table th { background: #16213e; }
        
        /* Tab header for responses */
        .swagger-ui .tab li { color: #b0b0b0 !important; }
        .swagger-ui .tab li.active { color: #64b5f6 !important; }
        
        /* Response body */
        .swagger-ui .highlight-code { background: #0f0f2e !important; border-radius: 6px !important; }
        
        /* Wrapper */
        .swagger-ui .wrapper { max-width: 1200px; }
    `,
    customSiteTitle: 'SPADA UPNYK API',
    customfavIcon: 'https://spada.upnyk.ac.id/pluginfile.php/1/core_admin/favicon/64x64/1672990133/favicon.ico',
};

app.use('/', swaggerUi.serve);
app.get('/', swaggerUi.setup(swaggerDocument, swaggerOptions));

// ── API Routes ───────────────────────────────────────────

// POST /api/login
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return fail(res, 'Username dan password diperlukan.', 400);
        }

        const spadaApi = new SpadaAPI();
        const loginInfo = await spadaApi.login(username, password);
        const token = createSession(spadaApi);

        ok(res, {
            token,
            userId: loginInfo.userId,
            fullname: loginInfo.fullname,
            message: 'Login berhasil! Gunakan token ini di header Authorization: Bearer <token>',
        });
    } catch (error) {
        fail(res, error.message, 401);
    }
});

// GET /api/session
app.get('/api/session', requireAuth, async (req, res) => {
    try {
        const status = await req.spadaApi.getSessionTimeRemaining();
        ok(res, status);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/courses
app.get('/api/courses', requireAuth, async (req, res) => {
    try {
        const classification = req.query.classification || 'all';
        const courses = await req.spadaApi.getAllCourses(classification);
        ok(res, {
            total: courses.length,
            courses,
        });
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/courses/recent
app.get('/api/courses/recent', requireAuth, async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 10;
        const courses = await req.spadaApi.getRecentCourses(limit);
        ok(res, courses);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/courses/starred
app.get('/api/courses/starred', requireAuth, async (req, res) => {
    try {
        const courses = await req.spadaApi.getStarredCourses();
        ok(res, courses);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/courses/:courseId/contents
app.get('/api/courses/:courseId/contents', requireAuth, async (req, res) => {
    try {
        const courseId = parseInt(req.params.courseId);
        const contents = await req.spadaApi.getCourseContents(courseId);
        ok(res, contents);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/courses/:courseId/assignments
app.get('/api/courses/:courseId/assignments', requireAuth, async (req, res) => {
    try {
        const courseId = parseInt(req.params.courseId);
        const assignments = await req.spadaApi.getAssignments(courseId);
        ok(res, {
            total: assignments.length,
            assignments,
        });
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/assignments/:cmid
app.get('/api/assignments/:cmid', requireAuth, async (req, res) => {
    try {
        const cmid = parseInt(req.params.cmid);
        const detail = await req.spadaApi.getAssignmentDetail(cmid);
        ok(res, detail);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/courses/:courseId/grades
app.get('/api/courses/:courseId/grades', requireAuth, async (req, res) => {
    try {
        const courseId = parseInt(req.params.courseId);
        const grades = await req.spadaApi.getGrades(courseId);
        ok(res, {
            total: grades.length,
            grades,
        });
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/courses/:courseId/quizzes
app.get('/api/courses/:courseId/quizzes', requireAuth, async (req, res) => {
    try {
        const courseId = parseInt(req.params.courseId);
        const quizzes = await req.spadaApi.getQuizzes(courseId);
        ok(res, {
            total: quizzes.length,
            quizzes,
        });
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/calendar/upcoming
app.get('/api/calendar/upcoming', requireAuth, async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 20;
        const events = await req.spadaApi.getUpcomingEvents(limit);
        ok(res, events);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/calendar/monthly
app.get('/api/calendar/monthly', requireAuth, async (req, res) => {
    try {
        const now = new Date();
        const year = parseInt(req.query.year) || now.getFullYear();
        const month = parseInt(req.query.month) || (now.getMonth() + 1);
        const calendar = await req.spadaApi.getCalendarMonthly(year, month);
        ok(res, calendar);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/notifications
app.get('/api/notifications', requireAuth, async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 20;
        const notifs = await req.spadaApi.getNotifications(limit);
        ok(res, notifs);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/notifications/unread
app.get('/api/notifications/unread', requireAuth, async (req, res) => {
    try {
        const count = await req.spadaApi.getUnreadNotificationCount();
        ok(res, { count: typeof count === 'number' ? count : 0 });
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/user/profile
app.get('/api/user/profile', requireAuth, async (req, res) => {
    try {
        const profile = await req.spadaApi.getUserProfile();
        ok(res, profile);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/user/preferences
app.get('/api/user/preferences', requireAuth, async (req, res) => {
    try {
        const prefs = await req.spadaApi.getUserPreferences();
        ok(res, prefs);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/recent-items
app.get('/api/recent-items', requireAuth, async (req, res) => {
    try {
        const items = await req.spadaApi.getRecentlyAccessedItems();
        ok(res, items);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/attendance/summary
app.get('/api/attendance/summary', requireAuth, async (req, res) => {
    try {
        const summary = await req.spadaApi.getAttendanceSummary();
        ok(res, summary);
    } catch (error) {
        fail(res, error.message);
    }
});

// GET /api/courses/:courseId/attendance
app.get('/api/courses/:courseId/attendance', requireAuth, async (req, res) => {
    try {
        const courseId = parseInt(req.params.courseId);
        const attendance = await req.spadaApi.getCourseAttendance(courseId);
        ok(res, attendance);
    } catch (error) {
        fail(res, error.message);
    }
});

// ── Start Server ─────────────────────────────────────────
app.listen(PORT, () => {
    console.log(`\n🚀 SPADA UPNYK API Server running on port ${PORT}`);
    console.log(`📖 Swagger UI: http://localhost:${PORT}/`);
    console.log(`\n💡 Login first: POST /api/login with {username, password}`);
    console.log(`   Then use the token in Authorization header: Bearer <token>\n`);
});
