/**
 * SPADA UPNYK API - Complete Example & Testing Script
 * 
 * Mendemonstrasikan semua fitur API wrapper untuk SPADA Moodle.
 * Menggunakan session-based authentication.
 * 
 * Usage:
 *   node example.js
 */

const SpadaAPI = require('./spada-api');

const USERNAME = process.env.SPADA_USERNAME || '123220098';
const PASSWORD = process.env.SPADA_PASSWORD || 'Batam_16012004';

function separator(title) {
    console.log('\n' + '═'.repeat(60));
    console.log(`  ${title}`);
    console.log('═'.repeat(60));
}

async function main() {
    const api = new SpadaAPI();

    try {
        // ── 1. LOGIN ──
        separator('1. LOGIN');
        console.log(`Logging in sebagai: ${USERNAME}`);
        const loginInfo = await api.login(USERNAME, PASSWORD);
        console.log(`User ID   : ${loginInfo.userId}`);
        console.log(`Sesskey   : ${loginInfo.sesskey}`);
        console.log(`Session   : ${loginInfo.sessionCookie?.substring(0, 16)}...`);

        // ── 2. SESSION STATUS ──
        separator('2. SESSION STATUS');
        const session = await api.getSessionTimeRemaining();
        console.log(`User ID         : ${session.userid}`);
        console.log(`Time remaining  : ${Math.floor(session.timeremaining / 60)} menit`);

        // ── 3. USER PROFILE ──
        separator('3. USER PROFILE');
        const profile = await api.getUserProfile();
        console.log(`Nama    : ${profile.fullname}`);
        console.log(`Email   : ${profile.email || 'N/A'}`);
        if (profile.details && Object.keys(profile.details).length > 0) {
            for (const [key, val] of Object.entries(profile.details)) {
                console.log(`${key.padStart(12)}: ${val}`);
            }
        }

        // ── 4. ALL ENROLLED COURSES ──
        separator('4. DAFTAR SEMUA COURSE YANG DIENROL');
        const allCourses = await api.getAllCourses('all');
        console.log(`Total course: ${allCourses.length}`);
        allCourses.forEach((c, i) => {
            console.log(`  ${(i + 1).toString().padStart(2)}. [ID:${c.id}] ${c.fullname}`);
            if (c.progress !== null && c.progress !== undefined) {
                console.log(`      Progress: ${c.progress}%`);
            }
        });

        // ── 5. RECENT COURSES ──
        separator('5. COURSE YANG BARU DIAKSES');
        const recentCourses = await api.getRecentCourses(5);
        if (Array.isArray(recentCourses)) {
            recentCourses.forEach((c, i) => {
                console.log(`  ${i + 1}. [ID:${c.id}] ${c.fullname}`);
            });
        } else {
            console.log('  Tidak ada data.');
        }

        // ── 6. RECENTLY ACCESSED ITEMS ──
        separator('6. ITEM YANG BARU DIAKSES');
        const recentItems = await api.getRecentlyAccessedItems();
        if (Array.isArray(recentItems) && recentItems.length > 0) {
            recentItems.slice(0, 10).forEach((item, i) => {
                console.log(`  ${i + 1}. [${item.modname}] ${item.name} (Course ID: ${item.courseid})`);
            });
        } else {
            console.log('  Tidak ada item terbaru.');
        }

        // ── 7. COURSE CONTENTS ──
        if (allCourses.length > 0) {
            const targetCourse = recentCourses && recentCourses.length > 0
                ? recentCourses[0]
                : allCourses[0];
            separator(`7. KONTEN COURSE: ${targetCourse.shortname || targetCourse.fullname}`);
            const contents = await api.getCourseContents(targetCourse.id);
            console.log(`Total activities: ${contents.totalActivities}`);

            if (contents.sectionNames && Object.keys(contents.sectionNames).length > 0) {
                console.log('\nSections:');
                for (const [id, name] of Object.entries(contents.sectionNames)) {
                    console.log(`  📁 Section ${id}: ${name}`);
                }
            }

            if (contents.activities.length > 0) {
                console.log('\nActivities:');
                contents.activities.forEach((a, i) => {
                    const icon = a.type === 'assign' ? '📝' :
                        a.type === 'resource' ? '📄' :
                            a.type === 'url' ? '🔗' :
                                a.type === 'forum' ? '💬' :
                                    a.type === 'quiz' ? '❓' :
                                        a.type === 'folder' ? '📂' :
                                            a.type === 'page' ? '📃' : '📦';
                    console.log(`  ${icon} [${a.type}] ${a.name} (CMID: ${a.cmid})`);
                });
            }
        }

        // ── 8. ASSIGNMENTS ──
        if (allCourses.length > 0) {
            const targetCourse = recentCourses && recentCourses.length > 0
                ? recentCourses[0]
                : allCourses[0];
            separator(`8. ASSIGNMENTS: ${targetCourse.shortname || targetCourse.fullname}`);
            const assignments = await api.getAssignments(targetCourse.id);
            if (assignments.length > 0) {
                assignments.forEach((a, i) => {
                    console.log(`  ${i + 1}. 📝 ${a.name}`);
                    if (a.dueDate) console.log(`     Deadline: ${a.dueDate}`);
                    if (a.submissionStatus) console.log(`     Status  : ${a.submissionStatus}`);
                    console.log(`     URL     : ${a.url || `${a.cmid}`}`);
                });

                // Get details of first assignment
                if (assignments[0].cmid) {
                    console.log('\n  --- Detail Assignment Pertama ---');
                    const detail = await api.getAssignmentDetail(assignments[0].cmid);
                    console.log(`  Judul   : ${detail.title}`);
                    console.log(`  Deadline: ${detail.dueDate || 'N/A'}`);
                    console.log(`  Status  : ${detail.submissionStatus || 'N/A'}`);
                    console.log(`  Nilai   : ${detail.grade || 'N/A'}`);
                    if (detail.description) {
                        console.log(`  Deskripsi: ${detail.description.substring(0, 200)}`);
                    }
                }
            } else {
                console.log('  Tidak ada assignments.');
            }
        }

        // ── 9. CALENDAR EVENTS ──
        separator('9. CALENDAR / UPCOMING EVENTS');
        const upcoming = await api.getUpcomingEvents(10);
        if (upcoming.events && upcoming.events.length > 0) {
            upcoming.events.forEach(e => {
                const date = new Date(e.timestart * 1000).toLocaleString('id-ID');
                console.log(`  📅 [${date}] ${e.name}`);
            });
        } else {
            console.log('  Tidak ada upcoming events.');
        }

        // Monthly calendar
        const now = new Date();
        const monthView = await api.getCalendarMonthly(now.getFullYear(), now.getMonth() + 1);
        console.log(`\nCalendar ${now.getFullYear()}-${now.getMonth() + 1}: loaded (${monthView.url || 'OK'})`);

        // ── 10. NOTIFICATIONS ──
        separator('10. NOTIFIKASI');
        const unreadCount = await api.getUnreadNotificationCount();
        console.log(`Notifikasi belum dibaca: ${typeof unreadCount === 'number' ? unreadCount : JSON.stringify(unreadCount)}`);

        const notifs = await api.getNotifications(5);
        if (notifs.notifications && notifs.notifications.length > 0) {
            notifs.notifications.forEach(n => {
                const date = new Date(n.timecreated * 1000).toLocaleString('id-ID');
                const read = n.read ? '✓' : '●';
                console.log(`  ${read} [${date}] ${n.subject}`);
            });
        } else {
            console.log('  Tidak ada notifikasi.');
        }

        // ── 11. GRADES (first course) ──
        if (allCourses.length > 0) {
            const targetCourse = recentCourses && recentCourses.length > 0
                ? recentCourses[0]
                : allCourses[0];
            separator(`11. NILAI: ${targetCourse.shortname || targetCourse.fullname}`);
            const grades = await api.getGrades(targetCourse.id);
            if (grades.length > 0) {
                grades.forEach(g => {
                    console.log(`  📊 ${g.name}: ${g.grade}`);
                });
            } else {
                console.log('  Belum ada data nilai yang ter-parse.');
            }
        }

        // ── 12. USER PREFERENCES ──
        separator('12. USER PREFERENCES');
        const prefs = await api.getUserPreferences();
        if (prefs.preferences) {
            prefs.preferences.slice(0, 10).forEach(p => {
                console.log(`  ${p.name}: ${p.value?.toString().substring(0, 60)}`);
            });
            if (prefs.preferences.length > 10) {
                console.log(`  ... dan ${prefs.preferences.length - 10} preferensi lainnya`);
            }
        }

        // ── SUMMARY ──
        separator('✅ SUMMARY');
        console.log(`User        : ${loginInfo.fullname || USERNAME} (ID: ${loginInfo.userId})`);
        console.log(`Total Course: ${allCourses.length} course terdaftar`);
        console.log(`Auth Method : Session-based (MoodleSession cookie)`);
        console.log(`Session     : ${loginInfo.sessionCookie?.substring(0, 16)}...`);
        console.log(`Sesskey     : ${loginInfo.sesskey}`);
        console.log('\n💡 API Methods yang tersedia via AJAX:');
        console.log('   • getCourses() / getAllCourses()');
        console.log('   • getRecentCourses()');
        console.log('   • getStarredCourses()');
        console.log('   • getRecentlyAccessedItems()');
        console.log('   • getUpcomingEvents()');
        console.log('   • getCalendarMonthly(year, month)');
        console.log('   • getNotifications() / getUnreadNotificationCount()');
        console.log('   • getUserPreferences()');
        console.log('\n💡 API Methods via page parsing:');
        console.log('   • getCourseContents(courseId)');
        console.log('   • getAssignments(courseId)');
        console.log('   • getAssignmentDetail(cmid)');
        console.log('   • getQuizzes(courseId)');
        console.log('   • getGrades(courseId)');
        console.log('   • getUserProfile()');
        console.log('   • downloadFile(url)');

    } catch (error) {
        console.error('\n❌ Error:', error.message);
        console.error(error.stack);
    }
}

main();
