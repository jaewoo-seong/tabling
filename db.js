const { Pool } = require('pg');

// Validate DATABASE_URL is set and not a placeholder
if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes('user:password@host')) {
  console.error('ERROR: DATABASE_URL is not configured.');
  console.error('On Railway: Add a PostgreSQL service and link it to your app.');
  console.error('Locally: Set DATABASE_URL in your .env file to a valid PostgreSQL connection string.');
  process.exit(1);
}

// Use DATABASE_URL (Railway provides this automatically)
const isLocal = process.env.DATABASE_URL.includes('localhost') || process.env.DATABASE_URL.includes('127.0.0.1');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocal ? false : { rejectUnauthorized: false }
});

// ==========================================
// INITIALIZE TABLES
// ==========================================

async function initializeDatabase() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Events table
    await client.query(`
      CREATE TABLE IF NOT EXISTS events (
        id UUID PRIMARY KEY,
        event_id VARCHAR(255) UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        event_name VARCHAR(500) NOT NULL,
        event_date DATE,
        location VARCHAR(500) NOT NULL,
        event_type VARCHAR(50) DEFAULT 'waitlist',
        total_tables INTEGER DEFAULT 10,
        max_group_size INTEGER DEFAULT 10,
        status VARCHAR(50) DEFAULT 'active',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Attendees table (waitlist)
    await client.query(`
      CREATE TABLE IF NOT EXISTS attendees (
        id UUID PRIMARY KEY,
        event_id VARCHAR(255) NOT NULL REFERENCES events(event_id) ON DELETE CASCADE,
        name VARCHAR(500) NOT NULL,
        group_size INTEGER DEFAULT 1,
        phone_number VARCHAR(100) DEFAULT '',
        email VARCHAR(500) DEFAULT '',
        status VARCHAR(50) DEFAULT 'waiting',
        registered_at TIMESTAMPTZ DEFAULT NOW(),
        seated_at TIMESTAMPTZ,
        notified_at TIMESTAMPTZ
      )
    `);

    // RSVP Sections table
    await client.query(`
      CREATE TABLE IF NOT EXISTS rsvp_sections (
        id UUID PRIMARY KEY,
        event_id VARCHAR(255) NOT NULL REFERENCES events(event_id) ON DELETE CASCADE,
        name VARCHAR(500) NOT NULL,
        start_time VARCHAR(50),
        capacity INTEGER DEFAULT 10,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // RSVP Reservations table
    await client.query(`
      CREATE TABLE IF NOT EXISTS reservations (
        id UUID PRIMARY KEY,
        section_id UUID NOT NULL REFERENCES rsvp_sections(id) ON DELETE CASCADE,
        event_id VARCHAR(255) NOT NULL REFERENCES events(event_id) ON DELETE CASCADE,
        name VARCHAR(500) NOT NULL,
        email VARCHAR(500) NOT NULL,
        group_size INTEGER DEFAULT 1,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Email templates table
    await client.query(`
      CREATE TABLE IF NOT EXISTS email_templates (
        id SERIAL PRIMARY KEY,
        event_id VARCHAR(255) NOT NULL REFERENCES events(event_id) ON DELETE CASCADE,
        template_type VARCHAR(50) NOT NULL,
        subject TEXT DEFAULT '',
        body TEXT DEFAULT '',
        minutes_before INTEGER DEFAULT 30,
        UNIQUE(event_id, template_type)
      )
    `);

    await client.query('COMMIT');
    console.log('Database tables initialized successfully');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Failed to initialize database:', err);
    throw err;
  } finally {
    client.release();
  }
}

// ==========================================
// EVENT QUERIES
// ==========================================

const eventQueries = {
  async getAll() {
    const { rows } = await pool.query(
      `SELECT id, event_id, event_name, location, status, created_at FROM events ORDER BY created_at DESC`
    );
    return rows.map(r => ({
      id: r.id,
      eventId: r.event_id,
      eventName: r.event_name,
      location: r.location,
      status: r.status,
      createdAt: r.created_at
    }));
  },

  async getByEventId(eventId) {
    const { rows } = await pool.query(
      `SELECT * FROM events WHERE event_id = $1`, [eventId]
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      eventId: r.event_id,
      passwordHash: r.password_hash,
      eventName: r.event_name,
      eventDate: r.event_date,
      location: r.location,
      eventType: r.event_type,
      totalTables: r.total_tables,
      maxGroupSize: r.max_group_size,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    };
  },

  async exists(eventId) {
    const { rows } = await pool.query(
      `SELECT 1 FROM events WHERE event_id = $1`, [eventId]
    );
    return rows.length > 0;
  },

  async create(event) {
    await pool.query(
      `INSERT INTO events (id, event_id, password_hash, event_name, event_date, location, event_type, total_tables, max_group_size, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [event.id, event.eventId, event.passwordHash, event.eventName, event.eventDate || null,
       event.location, event.eventType, event.totalTables, event.maxGroupSize,
       event.status, event.createdAt, event.updatedAt]
    );
  },

  async updateMaxGroupSize(eventId, maxGroupSize) {
    await pool.query(
      `UPDATE events SET max_group_size = $1, updated_at = NOW() WHERE event_id = $2`,
      [maxGroupSize, eventId]
    );
  }
};

// ==========================================
// ATTENDEE QUERIES (Waitlist)
// ==========================================

const attendeeQueries = {
  async getByEventId(eventId) {
    const { rows } = await pool.query(
      `SELECT * FROM attendees WHERE event_id = $1 ORDER BY registered_at ASC`, [eventId]
    );
    return rows.map(r => ({
      id: r.id,
      name: r.name,
      groupSize: r.group_size,
      phoneNumber: r.phone_number,
      email: r.email,
      status: r.status,
      registeredAt: r.registered_at,
      seatedAt: r.seated_at,
      notifiedAt: r.notified_at
    }));
  },

  async create(eventId, attendee) {
    await pool.query(
      `INSERT INTO attendees (id, event_id, name, group_size, phone_number, email, status, registered_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [attendee.id, eventId, attendee.name, attendee.groupSize,
       attendee.phoneNumber, attendee.email, attendee.status, attendee.registeredAt]
    );
  },

  async getById(eventId, id) {
    const { rows } = await pool.query(
      `SELECT * FROM attendees WHERE id = $1 AND event_id = $2`, [id, eventId]
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      name: r.name,
      groupSize: r.group_size,
      phoneNumber: r.phone_number,
      email: r.email,
      status: r.status,
      registeredAt: r.registered_at,
      seatedAt: r.seated_at,
      notifiedAt: r.notified_at
    };
  },

  async updateStatus(id, status, seatedAt = null) {
    await pool.query(
      `UPDATE attendees SET status = $1, seated_at = $2 WHERE id = $3`,
      [status, seatedAt, id]
    );
  },

  async setNotified(id) {
    await pool.query(
      `UPDATE attendees SET notified_at = NOW() WHERE id = $1`, [id]
    );
  },

  async delete(eventId, id) {
    const { rows } = await pool.query(
      `DELETE FROM attendees WHERE id = $1 AND event_id = $2 RETURNING *`, [id, eventId]
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      name: r.name,
      groupSize: r.group_size,
      phoneNumber: r.phone_number,
      email: r.email,
      status: r.status,
      registeredAt: r.registered_at,
      seatedAt: r.seated_at,
      notifiedAt: r.notified_at
    };
  }
};

// ==========================================
// RSVP SECTION QUERIES
// ==========================================

const sectionQueries = {
  async getByEventId(eventId) {
    const { rows: sections } = await pool.query(
      `SELECT * FROM rsvp_sections WHERE event_id = $1 ORDER BY created_at ASC`, [eventId]
    );

    // Load reservations for each section
    const result = [];
    for (const s of sections) {
      const { rows: reservations } = await pool.query(
        `SELECT * FROM reservations WHERE section_id = $1 ORDER BY created_at ASC`, [s.id]
      );
      result.push({
        id: s.id,
        name: s.name,
        startTime: s.start_time,
        capacity: s.capacity,
        createdAt: s.created_at,
        reservations: reservations.map(r => ({
          id: r.id,
          name: r.name,
          email: r.email,
          groupSize: r.group_size,
          sectionId: r.section_id,
          createdAt: r.created_at
        }))
      });
    }
    return result;
  },

  async getById(sectionId) {
    const { rows } = await pool.query(
      `SELECT * FROM rsvp_sections WHERE id = $1`, [sectionId]
    );
    if (rows.length === 0) return null;
    const s = rows[0];

    const { rows: reservations } = await pool.query(
      `SELECT * FROM reservations WHERE section_id = $1 ORDER BY created_at ASC`, [sectionId]
    );

    return {
      id: s.id,
      name: s.name,
      startTime: s.start_time,
      capacity: s.capacity,
      createdAt: s.created_at,
      reservations: reservations.map(r => ({
        id: r.id,
        name: r.name,
        email: r.email,
        groupSize: r.group_size,
        sectionId: r.section_id,
        createdAt: r.created_at
      }))
    };
  },

  async create(eventId, section) {
    await pool.query(
      `INSERT INTO rsvp_sections (id, event_id, name, start_time, capacity, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [section.id, eventId, section.name, section.startTime, section.capacity, section.createdAt]
    );
  },

  async update(sectionId, updates) {
    const sets = [];
    const values = [];
    let idx = 1;

    if (updates.name !== undefined) {
      sets.push(`name = $${idx++}`);
      values.push(updates.name);
    }
    if (updates.startTime !== undefined) {
      sets.push(`start_time = $${idx++}`);
      values.push(updates.startTime);
    }
    if (updates.capacity !== undefined) {
      sets.push(`capacity = $${idx++}`);
      values.push(updates.capacity);
    }

    if (sets.length === 0) return;
    values.push(sectionId);

    await pool.query(
      `UPDATE rsvp_sections SET ${sets.join(', ')} WHERE id = $${idx}`,
      values
    );
  },

  async delete(sectionId) {
    const { rows } = await pool.query(
      `DELETE FROM rsvp_sections WHERE id = $1 RETURNING *`, [sectionId]
    );
    if (rows.length === 0) return null;
    const s = rows[0];
    return { id: s.id, name: s.name, startTime: s.start_time, capacity: s.capacity };
  }
};

// ==========================================
// RESERVATION QUERIES
// ==========================================

const reservationQueries = {
  async create(eventId, sectionId, reservation) {
    await pool.query(
      `INSERT INTO reservations (id, section_id, event_id, name, email, group_size, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [reservation.id, sectionId, eventId, reservation.name, reservation.email,
       reservation.groupSize, reservation.createdAt]
    );
  },

  async delete(reservationId) {
    const { rows } = await pool.query(
      `DELETE FROM reservations WHERE id = $1 RETURNING *`, [reservationId]
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      name: r.name,
      email: r.email,
      groupSize: r.group_size,
      sectionId: r.section_id,
      createdAt: r.created_at
    };
  },

  async getById(reservationId) {
    const { rows } = await pool.query(
      `SELECT r.*, s.name as section_name, s.start_time as section_time
       FROM reservations r JOIN rsvp_sections s ON r.section_id = s.id
       WHERE r.id = $1`, [reservationId]
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      name: r.name,
      email: r.email,
      groupSize: r.group_size,
      sectionId: r.section_id,
      sectionName: r.section_name,
      sectionTime: r.section_time,
      createdAt: r.created_at
    };
  },

  async lookup(eventId, code, email) {
    // Code is first 8 chars of reservation id (uppercased)
    const { rows } = await pool.query(
      `SELECT r.*, s.id as section_id, s.name as section_name, s.start_time as section_time
       FROM reservations r JOIN rsvp_sections s ON r.section_id = s.id
       WHERE r.event_id = $1 AND LOWER(r.email) = LOWER($2)`, [eventId, email]
    );

    for (const r of rows) {
      const confirmationCode = r.id.slice(0, 8).toUpperCase();
      if (confirmationCode === code.toUpperCase()) {
        return {
          id: r.id,
          name: r.name,
          email: r.email,
          groupSize: r.group_size,
          sectionId: r.section_id,
          sectionName: r.section_name,
          sectionTime: r.section_time
        };
      }
    }
    return null;
  },

  async getGuestCountForSection(sectionId) {
    const { rows } = await pool.query(
      `SELECT COALESCE(SUM(group_size), 0) as total FROM reservations WHERE section_id = $1`, [sectionId]
    );
    return parseInt(rows[0].total);
  }
};

// ==========================================
// EMAIL TEMPLATE QUERIES
// ==========================================

const templateQueries = {
  async getByEventId(eventId) {
    const { rows } = await pool.query(
      `SELECT * FROM email_templates WHERE event_id = $1`, [eventId]
    );
    const templates = {};
    for (const r of rows) {
      templates[r.template_type] = {
        subject: r.subject,
        body: r.body,
        ...(r.template_type === 'reminder' ? { minutesBefore: r.minutes_before } : {})
      };
    }
    return templates;
  },

  async upsert(eventId, templateType, data) {
    await pool.query(
      `INSERT INTO email_templates (event_id, template_type, subject, body, minutes_before)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (event_id, template_type)
       DO UPDATE SET subject = $3, body = $4, minutes_before = $5`,
      [eventId, templateType, data.subject, data.body, data.minutesBefore || 30]
    );
  }
};

module.exports = {
  pool,
  initializeDatabase,
  eventQueries,
  attendeeQueries,
  sectionQueries,
  reservationQueries,
  templateQueries
};
