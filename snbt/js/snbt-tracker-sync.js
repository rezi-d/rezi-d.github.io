/**
 * Auto-sync helper antara simulasi.html / simulasi-akbar.html dan Study Tracker (snbt/tracker.html).
 * Menyimpan & memperbarui skor langsung ke localStorage `snbt_tracker_tryouts_v1`
 * tanpa membuat duplikat pada hari/paket yang sama.
 */
(function (global) {
    const STORAGE_KEY_TRYOUTS = 'snbt_tracker_tryouts_v1';
    const STORAGE_KEY_SYNCED = 'snbt_tracker_synced_keys_v1';
    const SUBTES_KEYS = ['pu', 'pbm', 'ppu', 'pk', 'lbi', 'lbe', 'pm'];
    const DEFAULT_PLACEHOLDER_NAMES = new Set(['', 'Try Out Perdana', 'Try Out 1']);

    function isPlainObject(val) {
        return val !== null && typeof val === 'object' && !Array.isArray(val);
    }

    function normalizeScore(val) {
        if (val === '' || val === null || val === undefined) return '';
        const num = typeof val === 'number' ? val : parseFloat(String(val).trim());
        if (!Number.isFinite(num)) return '';
        if (num < 0) return 0;
        if (num > 1000) return 1000;
        return Math.round(num);
    }

    function computeAverage(row) {
        if (!row) return '';
        let sum = 0;
        let count = 0;
        SUBTES_KEYS.forEach(k => {
            const raw = row[k];
            if (raw === '' || raw === null || raw === undefined) return;
            const num = Number(raw);
            if (Number.isFinite(num) && num >= 0 && num <= 1000) {
                sum += num;
                count++;
            }
        });
        return count > 0 ? Math.round(sum / count) : '';
    }

    function toLocalYMD(dateInput) {
        let dt = null;
        if (dateInput instanceof Date && !Number.isNaN(dateInput.getTime())) {
            dt = dateInput;
        } else if (typeof dateInput === 'string' && dateInput.trim()) {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateInput.trim());
            if (m) {
                return `${m[1]}-${m[2]}-${m[3]}`;
            }
            const parsed = new Date(dateInput);
            if (!Number.isNaN(parsed.getTime())) dt = parsed;
        }
        if (!dt) dt = new Date();
        const pad = n => String(n).padStart(2, '0');
        return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    }

    function readTryouts() {
        try {
            const raw = global.localStorage.getItem(STORAGE_KEY_TRYOUTS);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.filter(isPlainObject) : [];
        } catch (err) {
            return [];
        }
    }

    function writeTryouts(rows) {
        global.localStorage.setItem(STORAGE_KEY_TRYOUTS, JSON.stringify(rows));
    }

    function readSyncedKeys() {
        try {
            const raw = global.localStorage.getItem(STORAGE_KEY_SYNCED);
            if (!raw) return new Set();
            const parsed = JSON.parse(raw);
            return new Set(Array.isArray(parsed) ? parsed.filter(k => typeof k === 'string') : []);
        } catch (err) {
            return new Set();
        }
    }

    function addSyncedKey(syncKey) {
        if (!syncKey || typeof syncKey !== 'string') return;
        const set = readSyncedKeys();
        set.add(syncKey);
        global.localStorage.setItem(STORAGE_KEY_SYNCED, JSON.stringify(Array.from(set)));
    }

    function createRow(id, date, platform, syncKey) {
        return {
            id,
            date,
            platform,
            pu: '',
            pbm: '',
            ppu: '',
            pk: '',
            lbi: '',
            lbe: '',
            pm: '',
            avg: '',
            syncKey
        };
    }

    function syncToTracker(options) {
        if (!options || !isPlainObject(options.scores)) {
            return { ok: false, reason: 'invalid_scores' };
        }

        const cleanScores = {};
        let validCount = 0;
        SUBTES_KEYS.forEach(k => {
            if (Object.prototype.hasOwnProperty.call(options.scores, k)) {
                const s = normalizeScore(options.scores[k]);
                if (s !== '') {
                    cleanScores[k] = s;
                    validCount++;
                }
            }
        });

        if (validCount === 0) {
            return { ok: false, reason: 'no_valid_scores' };
        }

        const dateStr = toLocalYMD(options.date);
        const platformStr = String(options.platform || 'Try Out AjarKita').trim() || 'Try Out AjarKita';
        const syncKey = typeof options.syncKey === 'string' && options.syncKey.trim()
            ? options.syncKey.trim()
            : '';

        try {
            const rows = readTryouts();
            let targetIdx = syncKey ? rows.findIndex(r => r.syncKey === syncKey) : -1;
            let updated = false;

            if (targetIdx >= 0) {
                const existing = rows[targetIdx];
                existing.date = dateStr;
                existing.platform = platformStr;
                SUBTES_KEYS.forEach(k => {
                    if (Object.prototype.hasOwnProperty.call(cleanScores, k)) {
                        existing[k] = cleanScores[k];
                    } else {
                        existing[k] = normalizeScore(existing[k]);
                    }
                });
                existing.avg = computeAverage(existing);
                updated = true;
            } else if (
                rows.length === 1 &&
                computeAverage(rows[0]) === '' &&
                DEFAULT_PLACEHOLDER_NAMES.has(String(rows[0].platform || '').trim())
            ) {
                const replaced = createRow(1, dateStr, platformStr, syncKey);
                Object.assign(replaced, cleanScores);
                replaced.avg = computeAverage(replaced);
                rows[0] = replaced;
                targetIdx = 0;
            } else {
                const maxId = rows.reduce((m, r) => Math.max(m, Number(r && r.id) || 0), 0);
                const newRow = createRow(maxId + 1, dateStr, platformStr, syncKey);
                Object.assign(newRow, cleanScores);
                newRow.avg = computeAverage(newRow);
                rows.push(newRow);
                targetIdx = rows.length - 1;
            }

            writeTryouts(rows);
            if (syncKey) addSyncedKey(syncKey);

            return { ok: true, row: rows[targetIdx], updated };
        } catch (err) {
            console.error('Gagal menyinkronkan skor ke Study Tracker:', err);
            return { ok: false, reason: 'storage_error', error: err };
        }
    }

    function syncAkbarExamResult(params) {
        if (!params || !isPlainObject(params.subtesScores)) {
            return { ok: false, reason: 'invalid_params' };
        }
        const toId = Number(params.toId) || 1;
        const dateStr = toLocalYMD(params.timestamp);
        const scores = {};
        SUBTES_KEYS.forEach(k => {
            const entry = params.subtesScores[k];
            if (isPlainObject(entry) && entry.skorUtbk !== undefined) {
                scores[k] = entry.skorUtbk;
            } else if (typeof entry === 'number' || typeof entry === 'string') {
                scores[k] = entry;
            }
        });
        return syncToTracker({
            syncKey: `akbar:${toId}:${dateStr}`,
            date: dateStr,
            platform: `TO Akbar ${toId} (AjarKita)`,
            scores
        });
    }

    function syncSingleSubtesResult(params) {
        if (!params || !SUBTES_KEYS.includes(params.subtesId)) {
            return { ok: false, reason: 'invalid_subtes' };
        }
        const paketId = Number(params.paketId) || 1;
        const dateStr = toLocalYMD(params.timestamp);
        const scores = {};
        scores[params.subtesId] = params.skorUtbk;
        return syncToTracker({
            syncKey: `latihan:p${paketId}:${dateStr}`,
            date: dateStr,
            platform: `Latihan Paket ${paketId} (AjarKita)`,
            scores
        });
    }

    function backfillAkbarResults() {
        let importedCount = 0;
        try {
            const syncedKeys = readSyncedKeys();
            const existingKeys = new Set(
                readTryouts()
                    .map(r => (typeof r.syncKey === 'string' ? r.syncKey : ''))
                    .filter(Boolean)
            );

            for (let toId = 1; toId <= 5; toId++) {
                const raw = global.localStorage.getItem(`snbt_akbar_result_${toId}`);
                if (!raw) continue;
                let parsed = null;
                try {
                    parsed = JSON.parse(raw);
                } catch (e) {
                    continue;
                }
                if (!isPlainObject(parsed) || !isPlainObject(parsed.subtesScores)) continue;

                const dateStr = toLocalYMD(parsed.timestamp);
                const syncKey = `akbar:${toId}:${dateStr}`;
                if (syncedKeys.has(syncKey) || existingKeys.has(syncKey)) continue;

                const res = syncAkbarExamResult({
                    toId,
                    subtesScores: parsed.subtesScores,
                    timestamp: parsed.timestamp
                });
                if (res && res.ok) {
                    importedCount++;
                    existingKeys.add(syncKey);
                    syncedKeys.add(syncKey);
                }
            }
        } catch (err) {
            console.error('Gagal melakukan backfill hasil TO Akbar:', err);
        }
        return importedCount;
    }

    global.SnbtTrackerSync = {
        STORAGE_KEY_TRYOUTS,
        STORAGE_KEY_SYNCED,
        SUBTES_KEYS,
        toLocalYMD,
        syncToTracker,
        syncAkbarExamResult,
        syncSingleSubtesResult,
        backfillAkbarResults
    };
})(window);
