// Load environment variables from .env file
require('dotenv').config();

const express = require('express');
const path = require('path');
const bcrypt = require('bcrypt');
const session = require('express-session');
const { v4: uuidv4 } = require('uuid');
const emailService = require('./email-service');
const {
  initializeDatabase,
  eventQueries,
  attendeeQueries,
  sectionQueries,
  reservationQueries,
  templateQueries
} = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Build BASE_URL: Railway sets RAILWAY_PUBLIC_DOMAIN automatically
const BASE_URL = process.env.BASE_URL
  || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : null)
  || `http://localhost:${PORT}`;

// ==========================================
// MIDDLEWARE
// ==========================================

// Trust Railway's reverse proxy so secure cookies & req.protocol work
app.set('trust proxy', 1);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Session configuration
if (!process.env.SESSION_SECRET) {
  console.error('ERROR: SESSION_SECRET is not set. Please configure it in your .env file.');
  process.exit(1);
}

app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { 
    secure: process.env.NODE_ENV === 'production',
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  }
}));

// ==========================================
// AUTHENTICATION MIDDLEWARE
// ==========================================

function requireEventAuth(req, res, next) {
  const eventId = req.params.eventId;
  
  if (!eventId) {
    return res.status(400).json({ error: 'Event ID is required' });
  }
  
  // Check if user is authenticated for this event (session-based, no DB query needed here)
  if (!req.session.authenticatedEvents || !req.session.authenticatedEvents[eventId]) {
    return res.status(401).json({ error: 'Unauthorized. Please log in.' });
  }
  
  // Event existence will be checked in the route handler via DB queries
  next();
}

// ==========================================
// PUBLIC ROUTES
// ==========================================

// Start page - event selection/creation
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'pages', 'start.html'));
});

// Event creation page
app.get('/create-event', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'pages', 'create-event.html'));
});

// Event login page
app.get('/event/:eventId/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'pages', 'event-login.html'));
});

// Public signup page (no auth required)
app.get('/event/:eventId/signup', async (req, res) => {
  const eventId = req.params.eventId;
  if (!(await eventQueries.exists(eventId))) {
    return res.status(404).send('Event not found');
  }
  res.sendFile(path.join(__dirname, 'public', 'pages', 'signup.html'));
});

// Public waitlist page (no auth required)
app.get('/event/:eventId/waitlist', async (req, res) => {
  const eventId = req.params.eventId;
  if (!(await eventQueries.exists(eventId))) {
    return res.status(404).send('Event not found');
  }
  res.sendFile(path.join(__dirname, 'public', 'pages', 'waitlist.html'));
});

// Public RSVP reservation page (no auth required)
app.get('/event/:eventId/rsvp', async (req, res) => {
  const eventId = req.params.eventId;
  if (!(await eventQueries.exists(eventId))) {
    return res.status(404).send('Event not found');
  }
  res.sendFile(path.join(__dirname, 'public', 'pages', 'rsvp-reservation.html'));
});

// RSVP cancellation page (no auth required)
app.get('/event/:eventId/rsvp/cancel', async (req, res) => {
  const eventId = req.params.eventId;
  if (!(await eventQueries.exists(eventId))) {
    return res.status(404).send('Event not found');
  }
  res.sendFile(path.join(__dirname, 'public', 'pages', 'rsvp-cancel.html'));
});

// ==========================================
// PROTECTED ROUTES (Require Authentication)
// ==========================================

// Event dashboard (protected) - redirects based on event type
app.get('/event/:eventId/dashboard', requireEventAuth, async (req, res) => {
  const event = await eventQueries.getByEventId(req.params.eventId);
  if (event && event.eventType === 'rsvp') {
    return res.redirect(`/event/${req.params.eventId}/rsvp/dashboard`);
  }
  res.sendFile(path.join(__dirname, 'public', 'pages', 'dashboard.html'));
});

// RSVP Dashboard (protected)
app.get('/event/:eventId/rsvp/dashboard', requireEventAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'pages', 'rsvp-dashboard.html'));
});

// RSVP Email Settings (protected)
app.get('/event/:eventId/email-settings', requireEventAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'pages', 'rsvp-email-settings.html'));
});

// ==========================================
// API: EVENT MANAGEMENT
// ==========================================

// Get all events (for start page)
app.get('/api/events', async (req, res) => {
  try {
    const eventList = await eventQueries.getAll();
    res.json(eventList);
  } catch (error) {
    console.error('Error fetching events:', error);
    res.status(500).json({ error: 'Failed to fetch events' });
  }
});

// Create new event
app.post('/api/events', async (req, res) => {
  try {
    const { eventName, eventDate, location, eventId, password, confirmPassword, eventType } = req.body;
    
    // Validation
    if (!eventName || !eventDate || !location || !eventId || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }
    
    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }
    
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    
    // Check if eventId already exists
    if (await eventQueries.exists(eventId)) {
      return res.status(400).json({ error: 'Event ID already exists. Please choose a different one.' });
    }
    
    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);
    
    // Create event
    const event = {
      id: uuidv4(),
      eventId,
      passwordHash,
      eventName,
      eventDate,
      location,
      eventType: eventType || 'waitlist',
      totalTables: 10,
      maxGroupSize: 10,
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    
    await eventQueries.create(event);
    
    res.json({ 
      success: true, 
      eventId,
      eventType: event.eventType,
      message: 'Event created successfully'
    });
  } catch (error) {
    console.error('Error creating event:', error);
    res.status(500).json({ error: 'Failed to create event' });
  }
});

// Event login
app.post('/api/event/:eventId/login', async (req, res) => {
  try {
    const { eventId } = req.params;
    const { password } = req.body;
    
    const event = await eventQueries.getByEventId(eventId);
    
    if (!event) {
      return res.status(404).json({ error: 'Invalid Event ID or password' });
    }
    
    // Verify password
    const passwordMatch = await bcrypt.compare(password, event.passwordHash);
    
    if (!passwordMatch) {
      return res.status(401).json({ error: 'Invalid Event ID or password' });
    }
    
    // Create session
    if (!req.session.authenticatedEvents) {
      req.session.authenticatedEvents = {};
    }
    req.session.authenticatedEvents[eventId] = true;
    
    res.json({ 
      success: true,
      eventId,
      eventName: event.eventName
    });
  } catch (error) {
    console.error('Error logging in:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Event logout
app.post('/api/event/:eventId/logout', (req, res) => {
  const { eventId } = req.params;
  
  if (req.session.authenticatedEvents) {
    delete req.session.authenticatedEvents[eventId];
  }
  
  res.json({ success: true });
});

// Check auth status
app.get('/api/event/:eventId/auth-status', (req, res) => {
  const { eventId } = req.params;
  const isAuthenticated = req.session.authenticatedEvents && 
                          req.session.authenticatedEvents[eventId] === true;
  
  res.json({ authenticated: isAuthenticated });
});

// Get event info (public)
app.get('/api/event/:eventId/info', async (req, res) => {
  const { eventId } = req.params;
  const event = await eventQueries.getByEventId(eventId);
  
  if (!event) {
    return res.status(404).json({ error: 'Event not found' });
  }
  
  res.json({
    eventId: event.eventId,
    eventName: event.eventName,
    eventDate: event.eventDate,
    location: event.location,
    status: event.status,
    eventType: event.eventType || 'waitlist',
    maxGroupSize: event.maxGroupSize || 10
  });
});

// Update max group size (requires auth)
app.put('/api/event/:eventId/max-group-size', async (req, res) => {
  const { eventId } = req.params;
  const { maxGroupSize } = req.body;
  
  // Check authentication
  if (!req.session.authenticatedEvents || !req.session.authenticatedEvents[eventId]) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  
  const event = await eventQueries.getByEventId(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event not found' });
  }
  
  const size = parseInt(maxGroupSize);
  if (isNaN(size) || size < 1 || size > 10) {
    return res.status(400).json({ error: 'Max group size must be between 1 and 10' });
  }
  
  await eventQueries.updateMaxGroupSize(eventId, size);
  
  res.json({ success: true, maxGroupSize: size });
});

// ==========================================
// API: ATTENDEE MANAGEMENT (Per Event)
// ==========================================

// Get attendees for an event
app.get('/api/event/:eventId/attendees', async (req, res) => {
  const { eventId } = req.params;
  try {
    const attendees = await attendeeQueries.getByEventId(eventId);
    res.json(attendees);
  } catch (error) {
    console.error('Error fetching attendees:', error);
    res.status(500).json({ error: 'Failed to fetch attendees' });
  }
});

// Add attendee (public - for signup)
app.post('/api/event/:eventId/attendees', async (req, res) => {
  const { eventId } = req.params;
  
  const event = await eventQueries.getByEventId(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event not found' });
  }
  
  const { name, groupSize, phoneNumber, email } = req.body;
  
  if (!name || !groupSize) {
    return res.status(400).json({ error: 'Name and group size are required' });
  }
  
  const newAttendee = {
    id: uuidv4(),
    name,
    groupSize: parseInt(groupSize),
    phoneNumber: phoneNumber || '',
    email: email || '',
    status: 'waiting',
    registeredAt: new Date().toISOString(),
    seatedAt: null
  };
  
  try {
    await attendeeQueries.create(eventId, newAttendee);
    
    // Send signup confirmation email if email provided
    if (newAttendee.email) {
      emailService.sendSignupConfirmation(
        newAttendee, 
        event.eventName, 
        event.location,
        eventId
      ).catch(err => {
        console.error('Failed to send signup confirmation email:', err);
      });
    }
    
    res.json(newAttendee);
  } catch (error) {
    console.error('Error adding attendee:', error);
    res.status(500).json({ error: 'Failed to add attendee' });
  }
});

// Update attendee status (protected)
app.patch('/api/event/:eventId/attendees/:id', requireEventAuth, async (req, res) => {
  const { eventId, id } = req.params;
  const { status } = req.body;
  
  const attendee = await attendeeQueries.getById(eventId, id);
  
  if (!attendee) {
    return res.status(404).json({ error: 'Attendee not found' });
  }
  
  const event = await eventQueries.getByEventId(eventId);
  let seatedAt = null;
  
  if (status === 'seated') {
    seatedAt = new Date().toISOString();
    
    // Send notification email if email provided
    if (attendee.email) {
      emailService.sendNotificationEmail(
        attendee,
        event.eventName,
        event.location,
        eventId
      ).catch(err => {
        console.error('Failed to send notification email:', err);
      });
    }
  }
  
  await attendeeQueries.updateStatus(id, status, seatedAt);
  attendee.status = status;
  if (seatedAt) attendee.seatedAt = seatedAt;
  
  res.json(attendee);
});

// Notify attendee (send email notification) - protected
app.post('/api/event/:eventId/attendees/:id/notify', requireEventAuth, async (req, res) => {
  const { eventId, id } = req.params;
  
  const attendee = await attendeeQueries.getById(eventId, id);
  
  if (!attendee) {
    return res.status(404).json({ error: 'Attendee not found' });
  }
  
  const event = await eventQueries.getByEventId(eventId);
  
  // Mark as notified
  await attendeeQueries.setNotified(id);
  attendee.notifiedAt = new Date().toISOString();
  
  // Send notification email if email provided
  if (attendee.email) {
    try {
      await emailService.sendNotificationEmail(
        attendee,
        event.eventName,
        event.location,
        eventId
      );
      res.json({ success: true, message: 'Notification sent', attendee });
    } catch (err) {
      console.error('Failed to send notification email:', err);
      res.json({ success: true, message: 'Marked as notified (email failed)', attendee });
    }
  } else {
    res.json({ success: true, message: 'Marked as notified (no email)', attendee });
  }
});

// Delete attendee (protected)
app.delete('/api/event/:eventId/attendees/:id', requireEventAuth, async (req, res) => {
  const { eventId, id } = req.params;
  
  const deleted = await attendeeQueries.delete(eventId, id);
  
  if (!deleted) {
    return res.status(404).json({ error: 'Attendee not found' });
  }
  
  res.json(deleted);
});

// ==========================================
// API: RSVP SECTIONS MANAGEMENT
// ==========================================

// Get all sections for an event (public)
app.get('/api/event/:eventId/rsvp/sections', async (req, res) => {
  const { eventId } = req.params;
  
  if (!(await eventQueries.exists(eventId))) {
    return res.status(404).json({ error: 'Event not found' });
  }
  
  try {
    const sections = await sectionQueries.getByEventId(eventId);
    res.json(sections);
  } catch (error) {
    console.error('Error fetching sections:', error);
    res.status(500).json({ error: 'Failed to fetch sections' });
  }
});

// Create a new section (protected)
app.post('/api/event/:eventId/rsvp/sections', requireEventAuth, async (req, res) => {
  const { eventId } = req.params;
  const { name, startTime, capacity } = req.body;
  
  if (!name || !startTime || !capacity) {
    return res.status(400).json({ error: 'Name, start time, and capacity are required' });
  }
  
  const newSection = {
    id: uuidv4(),
    name,
    startTime,
    capacity: parseInt(capacity),
    reservations: [],
    createdAt: new Date().toISOString()
  };
  
  try {
    await sectionQueries.create(eventId, newSection);
    res.json(newSection);
  } catch (error) {
    console.error('Error creating section:', error);
    res.status(500).json({ error: 'Failed to create section' });
  }
});

// Update a section (protected)
app.patch('/api/event/:eventId/rsvp/sections/:sectionId', requireEventAuth, async (req, res) => {
  const { eventId, sectionId } = req.params;
  const { name, startTime, capacity } = req.body;
  
  const section = await sectionQueries.getById(sectionId);
  
  if (!section) {
    return res.status(404).json({ error: 'Section not found' });
  }
  
  if (capacity !== undefined) {
    const newCapacity = parseInt(capacity);
    const currentGuests = (section.reservations || []).reduce((sum, r) => sum + (r.groupSize || 1), 0);
    if (newCapacity < currentGuests) {
      return res.status(400).json({ error: 'Cannot reduce capacity below current guests' });
    }
  }
  
  const updates = {};
  if (name !== undefined) updates.name = name;
  if (startTime !== undefined) updates.startTime = startTime;
  if (capacity !== undefined) updates.capacity = parseInt(capacity);
  
  try {
    await sectionQueries.update(sectionId, updates);
    const updated = await sectionQueries.getById(sectionId);
    res.json(updated);
  } catch (error) {
    console.error('Error updating section:', error);
    res.status(500).json({ error: 'Failed to update section' });
  }
});

// Delete a section (protected)
app.delete('/api/event/:eventId/rsvp/sections/:sectionId', requireEventAuth, async (req, res) => {
  const { eventId, sectionId } = req.params;
  
  const deleted = await sectionQueries.delete(sectionId);
  
  if (!deleted) {
    return res.status(404).json({ error: 'Section not found' });
  }
  
  res.json(deleted);
});

// ==========================================
// API: RSVP RESERVATIONS MANAGEMENT
// ==========================================

// Create a reservation (public)
app.post('/api/event/:eventId/rsvp/sections/:sectionId/reservations', async (req, res) => {
  try {
    const { eventId, sectionId } = req.params;
    const { name, email, groupSize } = req.body;
    
    const event = await eventQueries.getByEventId(eventId);
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }
    
    if (!name || !email) {
      return res.status(400).json({ error: 'Name and email are required' });
    }
    
    const section = await sectionQueries.getById(sectionId);
    
    if (!section) {
      return res.status(404).json({ error: 'Section not found' });
    }
    
    const currentGuests = await reservationQueries.getGuestCountForSection(sectionId);
    const requestedSize = parseInt(groupSize) || 1;
    if (currentGuests + requestedSize > section.capacity) {
      return res.status(400).json({ error: `Not enough spots. Only ${section.capacity - currentGuests} spot(s) available.` });
    }
    
    const reservation = {
      id: uuidv4(),
      name,
      email,
      groupSize: parseInt(groupSize) || 1,
      sectionId,
      createdAt: new Date().toISOString()
    };
    
    await reservationQueries.create(eventId, sectionId, reservation);
    
    // Send response immediately so the client isn't blocked by email sending
    res.json(reservation);
    
    // Send confirmation email in the background (fire-and-forget)
    const templates = await templateQueries.getByEventId(eventId);
    const bookingTemplate = templates.booking || getDefaultRsvpTemplate('booking');
    
    if (email && emailService.isConfigured()) {
      try {
        const confirmationCode = reservation.id.slice(0, 8).toUpperCase();
        const cancelLink = `${BASE_URL}/event/${eventId}/rsvp/cancel?code=${confirmationCode}`;
        
        const subject = renderTemplate(bookingTemplate.subject, {
          guest_name: name,
          group_size: reservation.groupSize,
          section_name: section.name,
          section_time: formatTime(section.startTime),
          event_name: event.eventName,
          event_location: event.location,
          confirmation_code: confirmationCode,
          cancel_link: cancelLink
        });
        
        const body = renderTemplate(bookingTemplate.body, {
          guest_name: name,
          group_size: reservation.groupSize,
          section_name: section.name,
          section_time: formatTime(section.startTime),
          event_name: event.eventName,
          event_location: event.location,
          confirmation_code: confirmationCode,
          cancel_link: cancelLink
        });
        
        emailService.sendMail({
          to: email,
          subject: subject,
          text: body,
          html: emailService.convertToHtml(body)
        }).catch(err => {
          console.error('Failed to send RSVP confirmation email:', err);
        });
      } catch (err) {
        console.error('Failed to prepare RSVP confirmation email:', err);
      }
    }
  } catch (err) {
    console.error('Error creating reservation:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to create reservation. Please try again.' });
    }
  }
});

// Delete a reservation (public or protected depending on context)
app.delete('/api/event/:eventId/rsvp/sections/:sectionId/reservations/:reservationId', async (req, res) => {
  try {
    const { eventId, sectionId, reservationId } = req.params;
    const { sendEmail } = req.body || {};
    
    const event = await eventQueries.getByEventId(eventId);
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }
    
    const section = await sectionQueries.getById(sectionId);
    if (!section) {
      return res.status(404).json({ error: 'Section not found' });
    }
    
    const deleted = await reservationQueries.delete(reservationId);
    
    if (!deleted) {
      return res.status(404).json({ error: 'Reservation not found' });
    }
    
    // Send response immediately
    res.json(deleted);
    
    // Send cancellation email in the background if requested
    if (sendEmail && deleted.email && emailService.isConfigured()) {
      const templates = await templateQueries.getByEventId(eventId);
      const cancelTemplate = templates.cancellation || getDefaultRsvpTemplate('cancellation');
      
      try {
        const reservationLink = `${BASE_URL}/event/${eventId}/rsvp`;
        
        const subject = renderTemplate(cancelTemplate.subject, {
          guest_name: deleted.name,
          section_name: section.name,
          section_time: formatTime(section.startTime),
          event_name: event.eventName,
          event_location: event.location,
          reservation_link: reservationLink
        });
        
        const body = renderTemplate(cancelTemplate.body, {
          guest_name: deleted.name,
          section_name: section.name,
          section_time: formatTime(section.startTime),
          event_name: event.eventName,
          event_location: event.location,
          reservation_link: reservationLink
        });
        
        emailService.sendMail({
          to: deleted.email,
          subject: subject,
          text: body,
          html: emailService.convertToHtml(body)
        }).catch(err => {
          console.error('Failed to send cancellation email:', err);
        });
      } catch (err) {
        console.error('Failed to prepare cancellation email:', err);
      }
    }
  } catch (err) {
    console.error('Error deleting reservation:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to delete reservation. Please try again.' });
    }
  }
});

// Lookup reservation by code and email (public)
app.get('/api/event/:eventId/rsvp/lookup', async (req, res) => {
  const { eventId } = req.params;
  const { code, email } = req.query;
  
  if (!(await eventQueries.exists(eventId))) {
    return res.status(404).json({ error: 'Event not found' });
  }
  
  if (!code || !email) {
    return res.status(400).json({ error: 'Confirmation code and email are required' });
  }
  
  const reservation = await reservationQueries.lookup(eventId, code, email);
  
  if (!reservation) {
    return res.status(404).json({ error: 'Reservation not found. Please check your confirmation code and email.' });
  }
  
  res.json(reservation);
});

// ==========================================
// API: RSVP EMAIL TEMPLATES
// ==========================================

// Get all email templates for an event (protected)
app.get('/api/event/:eventId/rsvp/email-templates', requireEventAuth, async (req, res) => {
  const { eventId } = req.params;
  try {
    const templates = await templateQueries.getByEventId(eventId);
    res.json(templates);
  } catch (error) {
    console.error('Error fetching templates:', error);
    res.status(500).json({ error: 'Failed to fetch templates' });
  }
});

// Update a specific email template (protected)
app.put('/api/event/:eventId/rsvp/email-templates/:templateType', requireEventAuth, async (req, res) => {
  const { eventId, templateType } = req.params;
  const { subject, body, minutesBefore } = req.body;
  
  const validTypes = ['booking', 'cancellation', 'broadcast', 'individual', 'reminder'];
  if (!validTypes.includes(templateType)) {
    return res.status(400).json({ error: 'Invalid template type' });
  }
  
  try {
    await templateQueries.upsert(eventId, templateType, {
      subject,
      body,
      minutesBefore: (templateType === 'reminder' && minutesBefore !== undefined) ? parseInt(minutesBefore) || 30 : 30
    });
    
    const template = { subject, body };
    if (templateType === 'reminder') {
      template.minutesBefore = parseInt(minutesBefore) || 30;
    }
    
    res.json({ success: true, template });
  } catch (error) {
    console.error('Error updating template:', error);
    res.status(500).json({ error: 'Failed to update template' });
  }
});

// ==========================================
// API: RSVP EMAIL SENDING
// ==========================================

// Send broadcast email to all guests (protected)
app.post('/api/event/:eventId/rsvp/email/broadcast', requireEventAuth, async (req, res) => {
  const { eventId } = req.params;
  const { subject, message } = req.body;
  
  if (!subject || !message) {
    return res.status(400).json({ error: 'Subject and message are required' });
  }
  
  const event = await eventQueries.getByEventId(eventId);
  const sections = await sectionQueries.getByEventId(eventId);
  
  // Collect all emails
  const recipients = [];
  for (const section of sections) {
    for (const reservation of (section.reservations || [])) {
      if (reservation.email) {
        recipients.push({
          email: reservation.email,
          name: reservation.name,
          sectionName: section.name,
          sectionTime: section.startTime,
          groupSize: reservation.groupSize
        });
      }
    }
  }
  
  if (recipients.length === 0) {
    return res.json({ success: true, sentCount: 0, message: 'No recipients found' });
  }
  
  if (!emailService.isConfigured()) {
    return res.status(400).json({ error: 'Email service not configured' });
  }
  
  let sentCount = 0;
  for (const recipient of recipients) {
    try {
      const personalizedSubject = renderTemplate(subject, {
        guest_name: recipient.name,
        event_name: event.eventName,
        event_location: event.location,
        section_name: recipient.sectionName,
        section_time: formatTime(recipient.sectionTime),
        group_size: recipient.groupSize
      });
      
      const personalizedBody = renderTemplate(message, {
        guest_name: recipient.name,
        event_name: event.eventName,
        event_location: event.location,
        section_name: recipient.sectionName,
        section_time: formatTime(recipient.sectionTime),
        group_size: recipient.groupSize
      });
      
      await emailService.sendMail({
        to: recipient.email,
        subject: personalizedSubject,
        text: personalizedBody,
        html: emailService.convertToHtml(personalizedBody)
      });
      
      sentCount++;
    } catch (err) {
      console.error(`Failed to send broadcast email to ${recipient.email}:`, err);
    }
  }
  
  res.json({ success: true, sentCount, totalRecipients: recipients.length });
});

// Send individual email (protected)
app.post('/api/event/:eventId/rsvp/email/individual', requireEventAuth, async (req, res) => {
  const { eventId } = req.params;
  const { teamId, email, subject, message } = req.body;
  
  if (!email || !subject || !message) {
    return res.status(400).json({ error: 'Email, subject, and message are required' });
  }
  
  if (!emailService.isConfigured()) {
    return res.status(400).json({ error: 'Email service not configured' });
  }
  
  const event = await eventQueries.getByEventId(eventId);
  
  // Find the reservation to get context
  const sections = await sectionQueries.getByEventId(eventId);
  let reservation = null;
  let section = null;
  
  for (const s of sections) {
    const r = (s.reservations || []).find(res => res.id === teamId);
    if (r) {
      reservation = r;
      section = s;
      break;
    }
  }
  
  try {
    const personalizedSubject = renderTemplate(subject, {
      guest_name: reservation?.name || '',
      event_name: event.eventName,
      event_location: event.location,
      section_name: section?.name || '',
      section_time: section ? formatTime(section.startTime) : '',
      group_size: reservation?.groupSize || ''
    });
    
    const personalizedBody = renderTemplate(message, {
      guest_name: reservation?.name || '',
      event_name: event.eventName,
      event_location: event.location,
      section_name: section?.name || '',
      section_time: section ? formatTime(section.startTime) : '',
      group_size: reservation?.groupSize || ''
    });
    
    await emailService.sendMail({
      to: email,
      subject: personalizedSubject,
      text: personalizedBody,
      html: emailService.convertToHtml(personalizedBody)
    });
    
    res.json({ success: true, message: 'Email sent successfully' });
  } catch (err) {
    console.error('Failed to send individual email:', err);
    res.status(500).json({ error: 'Failed to send email' });
  }
});

// Send reminder emails (protected) - manually triggered
app.post('/api/event/:eventId/rsvp/email/reminder', requireEventAuth, async (req, res) => {
  const { eventId } = req.params;
  
  if (!(await eventQueries.exists(eventId))) {
    return res.status(404).json({ error: 'Event not found' });
  }
  
  if (!emailService.isConfigured()) {
    return res.status(400).json({ error: 'Email service not configured' });
  }
  
  const event = await eventQueries.getByEventId(eventId);
  const sections = await sectionQueries.getByEventId(eventId);
  const templates = await templateQueries.getByEventId(eventId);
  const reminderTemplate = templates.reminder || getDefaultRsvpTemplate('reminder');
  const minutesBefore = reminderTemplate.minutesBefore || 30;
  
  // Collect all recipients
  const recipients = [];
  for (const section of sections) {
    for (const reservation of (section.reservations || [])) {
      if (reservation.email) {
        recipients.push({
          email: reservation.email,
          name: reservation.name,
          sectionName: section.name,
          sectionTime: section.startTime,
          groupSize: reservation.groupSize
        });
      }
    }
  }
  
  if (recipients.length === 0) {
    return res.json({ success: true, sentCount: 0, message: 'No recipients found' });
  }
  
  let sentCount = 0;
  for (const recipient of recipients) {
    try {
      const personalizedSubject = renderTemplate(reminderTemplate.subject, {
        guest_name: recipient.name,
        event_name: event.eventName,
        event_location: event.location,
        section_name: recipient.sectionName,
        section_time: formatTime(recipient.sectionTime),
        group_size: recipient.groupSize,
        minutes_until: minutesBefore
      });
      
      const personalizedBody = renderTemplate(reminderTemplate.body, {
        guest_name: recipient.name,
        event_name: event.eventName,
        event_location: event.location,
        section_name: recipient.sectionName,
        section_time: formatTime(recipient.sectionTime),
        group_size: recipient.groupSize,
        minutes_until: minutesBefore
      });
      
      await emailService.sendMail({
        to: recipient.email,
        subject: personalizedSubject,
        text: personalizedBody,
        html: emailService.convertToHtml(personalizedBody)
      });
      
      sentCount++;
    } catch (err) {
      console.error(`Failed to send reminder email to ${recipient.email}:`, err);
    }
  }
  
  res.json({ success: true, sentCount, totalRecipients: recipients.length, minutesBefore });
});

// ==========================================
// HELPER FUNCTIONS
// ==========================================

function renderTemplate(template, variables) {
  let rendered = template || '';
  Object.keys(variables).forEach(key => {
    const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
    rendered = rendered.replace(regex, variables[key] || '');
  });
  return rendered;
}

function formatTime(timeStr) {
  if (!timeStr) return '';
  const [hours, minutes] = timeStr.split(':');
  const h = parseInt(hours);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${minutes} ${ampm}`;
}

function getDefaultRsvpTemplate(type) {
  const templates = {
    booking: {
      subject: 'Reservation Confirmed - {{event_name}}',
      body: `Hello {{guest_name}},

Your reservation has been confirmed!

Event: {{event_name}}
Location: {{event_location}}
Section: {{section_name}}
Time: {{section_time}}
Group Size: {{group_size}}
Confirmation Code: {{confirmation_code}}

If you need to cancel, visit: {{cancel_link}}

We look forward to seeing you!`
    },
    cancellation: {
      subject: 'Reservation Cancelled - {{event_name}}',
      body: `Hello {{guest_name}},

Your reservation has been successfully cancelled.

Event: {{event_name}}
Section: {{section_name}}
Time: {{section_time}}

If you'd like to make a new reservation, visit: {{reservation_link}}

Thank you.`
    },
    reminder: {
      subject: 'Reminder: {{event_name}} starts in {{minutes_until}} minutes',
      body: `Hello {{guest_name}},

This is a friendly reminder that your reservation is coming up!

Event: {{event_name}}
Location: {{event_location}}
Section: {{section_name}}
Time: {{section_time}}
Group Size: {{group_size}}

We look forward to seeing you soon!`,
      minutesBefore: 30
    }
  };
  return templates[type] || { subject: '', body: '' };
}

// ==========================================
// START SERVER
// ==========================================

async function startServer() {
  try {
    await initializeDatabase();
    console.log('Connected to PostgreSQL database');
    
    app.listen(PORT, () => {
      console.log(`\n====================================================`);
      console.log(`Multi-Event Waiting List Platform`);
      console.log(`====================================================`);
      console.log(`Server running on http://localhost:${PORT}`);
      console.log(`\nStart here: http://localhost:${PORT}/`);
      console.log(`====================================================\n`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

startServer();
