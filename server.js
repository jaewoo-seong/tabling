// Load environment variables from .env file
require('dotenv').config();

const express = require('express');
const path = require('path');
const bcrypt = require('bcrypt');
const session = require('express-session');
const { v4: uuidv4 } = require('uuid');
const emailService = require('./email-service');

const app = express();
const PORT = process.env.PORT || 3000;

// ==========================================
// IN-MEMORY DATA STORES
// ==========================================

// Events storage: { eventId: { id, eventId, passwordHash, eventName, location, ... } }
const events = new Map();

// Attendees per event: { eventId: [attendees] }
const eventAttendees = new Map();

// ==========================================
// MIDDLEWARE
// ==========================================

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname)));

// Session configuration
app.use(session({
  secret: process.env.SESSION_SECRET || 'your-secret-key-change-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: { 
    secure: false, // set to true in production with HTTPS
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
  
  // Check if event exists
  if (!events.has(eventId)) {
    return res.status(404).json({ error: 'Event not found' });
  }
  
  // Check if user is authenticated for this event
  if (!req.session.authenticatedEvents || !req.session.authenticatedEvents[eventId]) {
    return res.status(401).json({ error: 'Unauthorized. Please log in.' });
  }
  
  req.event = events.get(eventId);
  next();
}

// ==========================================
// PUBLIC ROUTES
// ==========================================

// Start page - event selection/creation
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'start.html'));
});

// Event creation page
app.get('/create-event', (req, res) => {
  res.sendFile(path.join(__dirname, 'create-event.html'));
});

// Event login page
app.get('/event/:eventId/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'event-login.html'));
});

// Public signup page (no auth required)
app.get('/event/:eventId/signup', (req, res) => {
  const eventId = req.params.eventId;
  if (!events.has(eventId)) {
    return res.status(404).send('Event not found');
  }
  res.sendFile(path.join(__dirname, 'signup.html'));
});

// Public waitlist page (no auth required)
app.get('/event/:eventId/waitlist', (req, res) => {
  const eventId = req.params.eventId;
  if (!events.has(eventId)) {
    return res.status(404).send('Event not found');
  }
  res.sendFile(path.join(__dirname, 'waitlist.html'));
});

// ==========================================
// PROTECTED ROUTES (Require Authentication)
// ==========================================

// Event dashboard (protected)
app.get('/event/:eventId/dashboard', requireEventAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard.html'));
});

// ==========================================
// API: EVENT MANAGEMENT
// ==========================================

// Get all events (for start page)
app.get('/api/events', (req, res) => {
  const eventList = Array.from(events.values()).map(e => ({
    id: e.id,
    eventId: e.eventId,
    eventName: e.eventName,
    location: e.location,
    status: e.status,
    createdAt: e.createdAt
  }));
  res.json(eventList);
});

// Create new event
app.post('/api/events', async (req, res) => {
  try {
    const { eventName, location, eventId, password, confirmPassword } = req.body;
    
    // Validation
    if (!eventName || !location || !eventId || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }
    
    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }
    
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    
    // Check if eventId already exists
    if (events.has(eventId)) {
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
      location,
      totalTables: 10,
      maxGroupSize: 10,
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    
    events.set(eventId, event);
    eventAttendees.set(eventId, []);
    
    res.json({ 
      success: true, 
      eventId,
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
    
    const event = events.get(eventId);
    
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
app.get('/api/event/:eventId/info', (req, res) => {
  const { eventId } = req.params;
  const event = events.get(eventId);
  
  if (!event) {
    return res.status(404).json({ error: 'Event not found' });
  }
  
  res.json({
    eventId: event.eventId,
    eventName: event.eventName,
    location: event.location,
    status: event.status,
    maxGroupSize: event.maxGroupSize || 10
  });
});

// Update max group size (requires auth)
app.put('/api/event/:eventId/max-group-size', (req, res) => {
  const { eventId } = req.params;
  const { maxGroupSize } = req.body;
  
  // Check authentication
  if (!req.session.authenticatedEvents || !req.session.authenticatedEvents[eventId]) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  
  const event = events.get(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event not found' });
  }
  
  const size = parseInt(maxGroupSize);
  if (isNaN(size) || size < 1 || size > 10) {
    return res.status(400).json({ error: 'Max group size must be between 1 and 10' });
  }
  
  event.maxGroupSize = size;
  event.updatedAt = new Date().toISOString();
  events.set(eventId, event);
  
  res.json({ success: true, maxGroupSize: size });
});

// ==========================================
// API: ATTENDEE MANAGEMENT (Per Event)
// ==========================================

// Get attendees for an event
app.get('/api/event/:eventId/attendees', (req, res) => {
  const { eventId } = req.params;
  const attendees = eventAttendees.get(eventId) || [];
  res.json(attendees);
});

// Add attendee (public - for signup)
app.post('/api/event/:eventId/attendees', (req, res) => {
  const { eventId } = req.params;
  
  if (!events.has(eventId)) {
    return res.status(404).json({ error: 'Event not found' });
  }
  
  const { name, groupSize, phoneNumber, email } = req.body;
  
  if (!name || !groupSize) {
    return res.status(400).json({ error: 'Name and group size are required' });
  }
  
  const attendees = eventAttendees.get(eventId) || [];
  const event = events.get(eventId);
  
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
  
  attendees.push(newAttendee);
  eventAttendees.set(eventId, attendees);
  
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
});

// Update attendee status (protected)
app.patch('/api/event/:eventId/attendees/:id', requireEventAuth, (req, res) => {
  const { eventId, id } = req.params;
  const { status } = req.body;
  
  const attendees = eventAttendees.get(eventId) || [];
  const attendee = attendees.find(a => a.id === id);
  
  if (!attendee) {
    return res.status(404).json({ error: 'Attendee not found' });
  }
  
  const event = events.get(eventId);
  attendee.status = status;
  
  if (status === 'seated') {
    attendee.seatedAt = new Date().toISOString();
    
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
  
  res.json(attendee);
});

// Notify attendee (send email notification) - protected
app.post('/api/event/:eventId/attendees/:id/notify', requireEventAuth, async (req, res) => {
  const { eventId, id } = req.params;
  
  const attendees = eventAttendees.get(eventId) || [];
  const attendee = attendees.find(a => a.id === id);
  
  if (!attendee) {
    return res.status(404).json({ error: 'Attendee not found' });
  }
  
  const event = events.get(eventId);
  
  // Mark as notified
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
app.delete('/api/event/:eventId/attendees/:id', requireEventAuth, (req, res) => {
  const { eventId, id } = req.params;
  
  const attendees = eventAttendees.get(eventId) || [];
  const index = attendees.findIndex(a => a.id === id);
  
  if (index === -1) {
    return res.status(404).json({ error: 'Attendee not found' });
  }
  
  const deleted = attendees.splice(index, 1);
  eventAttendees.set(eventId, attendees);
  
  res.json(deleted[0]);
});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, () => {
  console.log(`\n====================================================`);
  console.log(`Multi-Event Waiting List Platform`);
  console.log(`====================================================`);
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`\nStart here: http://localhost:${PORT}/`);
  console.log(`====================================================\n`);
});
