/* ============================== IMPORT DEPENDENCIES ============================== */

const pool = require('../config/db');

/* ============================== PREPAREDNESS ITEMS ============================== */

const PREPAREDNESS_ITEMS = Object.freeze([
    { key: 'water-food', label: 'Drinking water and ready-to-eat food are prepared.' },
    { key: 'first-aid', label: 'A first-aid kit and essential medicines are available.' },
    { key: 'light-radio-power', label: 'A flashlight, radio, batteries, and power bank are ready.' },
    { key: 'evacuation-route', label: 'Household members know the evacuation route and meeting point.' },
    { key: 'emergency-contacts', label: 'Emergency contact numbers are accessible to household members.' },
    { key: 'documents', label: 'Important documents and essential items are stored securely.' }
]);


/* ============================== ANNOUNCEMENTS ============================== */

async function getPublicAnnouncements() {
    const result = await pool.query(
        `SELECT announcement_id, title, body, category, priority, published_at, expires_at
         FROM public.emrs_announcements
         WHERE publication_status = 'Published'
           AND audience = 'Public'
           AND barangay_id IS NULL
           AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
         ORDER BY CASE priority WHEN 'Critical' THEN 1 WHEN 'Urgent' THEN 2 WHEN 'Important' THEN 3 ELSE 4 END,
                  published_at DESC`
    );
    return result.rows;
}


async function getResidentAnnouncements(userId) {
    const result = await pool.query(
        `SELECT a.announcement_id, a.title, a.body, a.category, a.priority,
                a.published_at, a.expires_at,
                CASE WHEN r.read_at IS NULL THEN false ELSE true END AS is_read
         FROM public.emrs_announcements a
         LEFT JOIN public.emrs_announcement_reads r
           ON r.announcement_id = a.announcement_id AND r.user_id = $1
         LEFT JOIN public.resident_profiles rp ON rp.user_id = $1
         WHERE a.publication_status = 'Published'
           AND (a.expires_at IS NULL OR a.expires_at > CURRENT_TIMESTAMP)
           AND (a.audience IN ('Public', 'Residents') OR (a.audience = 'Barangay' AND a.barangay_id = rp.barangay_id))
         ORDER BY CASE a.priority WHEN 'Critical' THEN 1 WHEN 'Urgent' THEN 2 WHEN 'Important' THEN 3 ELSE 4 END,
                  a.published_at DESC`, [userId]
    );
    return result.rows;
}


async function markAnnouncementRead(userId, announcementId) {
    const result = await pool.query(
        `INSERT INTO public.emrs_announcement_reads (announcement_id, user_id)
         SELECT a.announcement_id, $1
         FROM public.emrs_announcements a
         LEFT JOIN public.resident_profiles rp ON rp.user_id = $1
         WHERE a.announcement_id = $2
           AND a.publication_status = 'Published'
           AND (a.expires_at IS NULL OR a.expires_at > CURRENT_TIMESTAMP)
           AND (
               a.audience IN ('Public', 'Residents')
               OR (a.audience = 'Barangay' AND a.barangay_id = rp.barangay_id)
           )
         ON CONFLICT (announcement_id, user_id) DO NOTHING
         RETURNING announcement_id`, [userId, announcementId]
    );
    if (result.rowCount) return true;
    const exists = await pool.query(
        `SELECT 1
         FROM public.emrs_announcement_reads r
         JOIN public.emrs_announcements a ON a.announcement_id = r.announcement_id
         LEFT JOIN public.resident_profiles rp ON rp.user_id = $1
         WHERE r.user_id = $1
           AND r.announcement_id = $2
           AND a.publication_status = 'Published'
           AND (a.expires_at IS NULL OR a.expires_at > CURRENT_TIMESTAMP)
           AND (
               a.audience IN ('Public', 'Residents')
               OR (a.audience = 'Barangay' AND a.barangay_id = rp.barangay_id)
           )`,
        [userId, announcementId]
    );
    return exists.rowCount > 0;
}


/* ============================== HOUSEHOLD DATA ============================== */

async function getHousehold(userId) {
    const householdResult = await pool.query(
        `SELECT household_id, emergency_meeting_point, notes, updated_at
         FROM public.emrs_households WHERE resident_user_id = $1`, [userId]
    );
    if (!householdResult.rowCount) return { household: null, members: [], contacts: [] };
    const household = householdResult.rows[0];
    const [members, contacts] = await Promise.all([
        pool.query(`SELECT household_member_id, member_name, relationship, age, contact_number, assistance_notes, created_at, updated_at
                   FROM public.emrs_household_members WHERE household_id = $1 ORDER BY household_member_id`, [household.household_id]),
        pool.query(`SELECT contact_id, contact_name, relationship, contact_number, is_primary, created_at
                   FROM public.emrs_household_contacts WHERE household_id = $1 ORDER BY is_primary DESC, contact_id`, [household.household_id])
    ]);
    return { household, members: members.rows, contacts: contacts.rows };
}


async function saveHousehold(userId, input) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const upsert = await client.query(
            `INSERT INTO public.emrs_households (resident_user_id, emergency_meeting_point, notes)
             VALUES ($1, $2, $3)
             ON CONFLICT (resident_user_id) DO UPDATE SET
               emergency_meeting_point = EXCLUDED.emergency_meeting_point,
               notes = EXCLUDED.notes,
               updated_at = CURRENT_TIMESTAMP
             RETURNING household_id`,
            [userId, input.emergencyMeetingPoint || null, input.notes || null]
        );
        const householdId = upsert.rows[0].household_id;
        await client.query('DELETE FROM public.emrs_household_members WHERE household_id = $1', [householdId]);
        await client.query('DELETE FROM public.emrs_household_contacts WHERE household_id = $1', [householdId]);
        for (const member of input.members) {
            await client.query(
                `INSERT INTO public.emrs_household_members (household_id, member_name, relationship, age, contact_number, assistance_notes)
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                [householdId, member.name, member.relationship || null, member.age ?? null, member.contactNumber || null, member.assistanceNotes || null]
            );
        }
        for (const contact of input.contacts) {
            await client.query(
                `INSERT INTO public.emrs_household_contacts (household_id, contact_name, relationship, contact_number, is_primary)
                 VALUES ($1, $2, $3, $4, $5)`,
                [householdId, contact.name, contact.relationship || null, contact.contactNumber, contact.isPrimary === true]
            );
        }
        await client.query('COMMIT');
        return getHousehold(userId);
    } catch (error) {
        try {
            await client.query('ROLLBACK');
        } catch (rollbackError) {
            console.error('Household transaction rollback failed:', rollbackError.message);
        }
        throw error;
    } finally {
        client.release();
    }
}


/* ============================== PREPAREDNESS ============================== */

async function getPreparedness(userId) {
    const saved = await pool.query(
        `SELECT item_key, is_completed, completed_at FROM public.emrs_preparedness_progress WHERE user_id = $1`, [userId]
    );
    const progressMap = new Map(saved.rows.map(row => [row.item_key, row]));
    return PREPAREDNESS_ITEMS.map(item => {
        const row = progressMap.get(item.key);
        return { ...item, completed: row ? row.is_completed : false, completedAt: row ? row.completed_at : null };
    });
}


async function updatePreparednessItem(userId, itemKey, completed) {
    if (!PREPAREDNESS_ITEMS.some(item => item.key === itemKey)) return false;
    await pool.query(
        `INSERT INTO public.emrs_preparedness_progress (user_id, item_key, is_completed, completed_at)
         VALUES ($1, $2, $3, CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE NULL END)
         ON CONFLICT (user_id, item_key) DO UPDATE SET
           is_completed = EXCLUDED.is_completed,
           completed_at = EXCLUDED.completed_at,
           updated_at = CURRENT_TIMESTAMP`, [userId, itemKey, completed]
    );
    return true;
}


/* ============================== EVACUATION CENTERS ============================== */

async function getEvacuationCenters(filters = {}) {
    const conditions = [];
    const values = [];
    if (filters.barangayId) {
        values.push(filters.barangayId);
        conditions.push(`c.barangay_id = $${values.length}`);
    }
    if (filters.status) {
        values.push(filters.status);
        conditions.push(`c.status = $${values.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await pool.query(
        `SELECT c.center_id, c.center_name, c.address, c.barangay_id, b.barangay_name,
                c.latitude, c.longitude, c.capacity, c.occupancy, c.status,
                c.facilities, c.accessibility_info, c.contact_name, c.contact_number,
                c.capacity_source, c.capacity_updated_at, c.updated_at
         FROM public.emrs_evacuation_centers c
         LEFT JOIN public.barangays b ON b.barangay_id = c.barangay_id
         ${where} ORDER BY c.center_name`, values
    );
    return result.rows;
}


/* ============================== ASSISTANCE ============================== */

async function getAssistancePrograms() {
    const result = await pool.query(
        `SELECT program_id, program_name, description, eligibility, instructions, contact_information, published_at
         FROM public.emrs_assistance_programs WHERE is_active = true
         ORDER BY published_at DESC NULLS LAST, program_name`
    );
    return result.rows;
}


async function createAssistanceRequest(userId, input) {
    let result;

    if (input.programId) {
        // Validate the program and insert in one statement to avoid a deactivation race.
        result = await pool.query(
            `INSERT INTO public.emrs_assistance_requests
                (resident_user_id, program_id, request_type, details)
             SELECT $1, p.program_id, $3, $4
             FROM public.emrs_assistance_programs p
             WHERE p.program_id = $2 AND p.is_active = true
             RETURNING request_id, program_id, request_type, details, status, created_at, updated_at`,
            [userId, input.programId, input.requestType, input.details]
        );
        if (!result.rowCount) return null;
    } else {
        result = await pool.query(
            `INSERT INTO public.emrs_assistance_requests
                (resident_user_id, program_id, request_type, details)
             VALUES ($1, NULL, $2, $3)
             RETURNING request_id, program_id, request_type, details, status, created_at, updated_at`,
            [userId, input.requestType, input.details]
        );
    }

    return result.rows[0];
}


async function getResidentAssistanceRequests(userId) {
    const result = await pool.query(
        `SELECT r.request_id, r.program_id, p.program_name, r.request_type, r.details,
                r.status, r.status_notes, r.created_at, r.updated_at
         FROM public.emrs_assistance_requests r
         LEFT JOIN public.emrs_assistance_programs p ON p.program_id = r.program_id
         WHERE r.resident_user_id = $1 ORDER BY r.created_at DESC`, [userId]
    );
    return result.rows;
}


/* ============================== HAZARD OBSERVATIONS ============================== */

async function createHazardObservation(userId, input) {
    const result = await pool.query(
        `INSERT INTO public.emrs_hazard_observations (submitted_by, category, description, latitude, longitude, location_description)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING observation_id, category, description, latitude, longitude, location_description, status, created_at`,
        [userId, input.category, input.description, input.latitude ?? null, input.longitude ?? null, input.locationDescription || null]
    );
    return result.rows[0];
}


async function getResidentHazardObservations(userId) {
    const result = await pool.query(
        `SELECT observation_id, category, description, latitude, longitude, location_description,
                status, reviewer_notes, reviewed_at, created_at, updated_at
         FROM public.emrs_hazard_observations WHERE submitted_by = $1 ORDER BY created_at DESC`, [userId]
    );
    return result.rows;
}


/* ============================== RESIDENT COMMUNITY MAP DATA ============================== */

async function getResidentMapData() {
    const [centers, observations, hazardPatterns] = await Promise.all([
        getEvacuationCenters(),
        pool.query(
            `SELECT observation_id, category, description, latitude, longitude, location_description, reviewed_at
             FROM public.emrs_hazard_observations
             WHERE status = 'Verified' AND latitude IS NOT NULL AND longitude IS NOT NULL
             ORDER BY reviewed_at DESC`
        ),
        pool.query(
            `SELECT category,
                    ROUND(latitude::numeric, 2)::numeric AS latitude_band,
                    ROUND(longitude::numeric, 2)::numeric AS longitude_band,
                    COUNT(*)::integer AS observation_count,
                    MIN(created_at) AS first_observed_at,
                    MAX(created_at) AS last_observed_at
             FROM public.emrs_hazard_observations
             WHERE status = 'Verified'
               AND latitude IS NOT NULL AND longitude IS NOT NULL
               AND created_at >= CURRENT_TIMESTAMP - INTERVAL '30 days'
             GROUP BY category, ROUND(latitude::numeric, 2), ROUND(longitude::numeric, 2)
             HAVING COUNT(*) >= 3
             ORDER BY observation_count DESC, last_observed_at DESC
             LIMIT 20`
        )
    ]);
    return {
        centers: centers.filter(center => center.latitude !== null && center.longitude !== null),
        verifiedObservations: observations.rows,
        hazardPatterns: hazardPatterns.rows
    };
}


module.exports = {
    PREPAREDNESS_ITEMS,
    getPublicAnnouncements,
    getResidentAnnouncements,
    markAnnouncementRead,
    getHousehold,
    saveHousehold,
    getPreparedness,
    updatePreparednessItem,
    getEvacuationCenters,
    getAssistancePrograms,
    createAssistanceRequest,
    getResidentAssistanceRequests,
    createHazardObservation,
    getResidentHazardObservations,
    getResidentMapData
};
