const express = require('express');
const path = require('path');
const emailService = require('./email-service');

const app = express();
const PORT = process.env.PORT || 3000;

// In-memory storage for attendees and settings (replace with database in production)
const attendees = [];
let eventSettings = {
    eventName: 'Test Event Updated',
    location: 'Test Location',
    emailEnabled: true,
    senderEmail: process.env.SMTP_USER || 'noreply@example.com',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: process.env.SMTP_PORT || '',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASSWORD || '',
    secure: false
  },
    templates: {
        signup: `Hello {{group_name}},

Thank you for joining the waiting list for {{event_name}}!

Your reservation is confirmed and you'll be notified when your table is ready. Please check your email for updates.

See you soon!`,
        notification: `Hello {{group_name}},

Great news! Your table at {{event_name}} is almost ready. Please come to the counter now.

Thank you!`
    }
};

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname)));

// ==========================================
// ROUTES
// ==========================================

// Main dashboard
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Settings page
app.get('/settings', (req, res) => {
  res.sendFile(path.join(__dirname, 'settings.html'));
});

// Signup flow
app.get('/signup', (req, res) => {
  res.sendFile(path.join(__dirname, 'signup.html'));
});

// Public waitlist page (placeholder for now)
app.get('/waitlist', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Public Waiting List</title>
      <style>
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          background: linear-gradient(135deg, #0f1419 0%, #161a26 100%);
          color: #ffffff;
          margin: 0;
          padding: 40px 20px;
        }
        .container {
          max-width: 800px;
          margin: 0 auto;
        }
        h1 {
          font-size: 2.5rem;
          margin-bottom: 8px;
        }
        .waitlist-info {
          background: #1a1f28;
          border: 1px solid #2a2f3a;
          border-radius: 12px;
          padding: 32px;
          margin-bottom: 24px;
          text-align: center;
        }
        .waitlist-count {
          font-size: 3rem;
          font-weight: 700;
          color: #22c55e;
          margin: 16px 0;
        }
        .attendee-list {
          background: #1a1f28;
          border: 1px solid #2a2f3a;
          border-radius: 12px;
          overflow: hidden;
        }
        .attendee-item {
          padding: 16px;
          border-bottom: 1px solid #2a2f3a;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .attendee-item:last-child {
          border-bottom: none;
        }
        .attendee-name {
          font-weight: 600;
        }
        .group-size {
          background: rgba(34, 197, 94, 0.15);
          color: #22c55e;
          padding: 4px 12px;
          border-radius: 20px;
          font-size: 0.875rem;
          font-weight: 600;
        }
        .btn {
          display: inline-block;
          padding: 12px 24px;
          background: #22c55e;
          color: #0f1419;
          border-radius: 12px;
          text-decoration: none;
          font-weight: 600;
          margin-top: 16px;
        }
        .btn:hover {
          background: #16a34a;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <h1>Public Waiting List</h1>
        <div class="waitlist-info">
          <p>Current Position in Queue</p>
          <div class="waitlist-count" id="waiting-count">0</div>
          <p id="last-update">Last updated: Now</p>
        </div>
        <div class="attendee-list" id="attendee-list"></div>
        <a href="/signup" class="btn">Join Queue</a>
      </div>
      <script>
        async function loadWaitlist() {
          try {
            const response = await fetch('/api/attendees');
            const data = await response.json();
            
            const count = data.filter(a => a.status === 'waiting').length;
            document.getElementById('waiting-count').textContent = count;
            
            const list = document.getElementById('attendee-list');
            if (data.length === 0) {
              list.innerHTML = '<div style="padding: 32px; text-align: center; color: #8b92a6;">No one on the waiting list</div>';
              return;
            }
            
            list.innerHTML = data
              .filter(a => a.status === 'waiting')
              .map((a, i) => \`
                <div class="attendee-item">
                  <div>
                    <div class="attendee-name">#\${i + 1} - \${a.name}</div>
                    <div style="color: #8b92a6; font-size: 0.875rem; margin-top: 4px;">Registered at \${new Date(a.registeredAt).toLocaleTimeString()}</div>
                  </div>
                  <span class="group-size">\${a.groupSize} \${a.groupSize === 1 ? 'person' : 'people'}</span>
                </div>
              \`).join('');
          } catch (error) {
            console.error('Error loading waitlist:', error);
          }
        }
        
        loadWaitlist();
        // Refresh every 5 seconds
        setInterval(loadWaitlist, 5000);
      </script>
    </body>
    </html>
  `);
});

// ==========================================
// SETTINGS ENDPOINTS
// ==========================================

// Get settings
app.get('/api/settings', (req, res) => {
  res.json(eventSettings);
});

// Update settings
app.patch('/api/settings', (req, res) => {
  try {
    const { eventName, location, emailEnabled } = req.body;
    
    if (eventName !== undefined) eventSettings.eventName = eventName;
    if (location !== undefined) eventSettings.location = location;
    if (emailEnabled !== undefined) eventSettings.emailEnabled = emailEnabled;
    
    res.json(eventSettings);
  } catch (error) {
    console.error('Error updating settings:', error);
    res.status(500).json({ message: 'Failed to update settings' });
  }
});

// Update SMTP settings (and sender email)
app.patch('/api/settings/smtp', (req, res) => {
  try {
    const { senderEmail, smtp } = req.body;

    if (senderEmail !== undefined) eventSettings.senderEmail = senderEmail;

    if (smtp) {
      const { host, port, user, pass, secure } = smtp;
      if (!eventSettings.smtp) eventSettings.smtp = {};
      if (host !== undefined) eventSettings.smtp.host = host;
      if (port !== undefined) eventSettings.smtp.port = port;
      if (user !== undefined) eventSettings.smtp.user = user;
      if (pass !== undefined) eventSettings.smtp.pass = pass;
      if (secure !== undefined) eventSettings.smtp.secure = secure;
    }

    // Reconfigure email service at runtime
    try {
      emailService.configure(eventSettings.smtp, eventSettings.senderEmail);
    } catch (err) {
      console.error('Failed to reconfigure email service:', err);
    }

    res.json(eventSettings);
  } catch (error) {
    console.error('Error updating SMTP settings:', error);
    res.status(500).json({ message: 'Failed to update SMTP settings' });
  }
});

// Update email templates
app.patch('/api/settings/templates', (req, res) => {
  try {
    const { signup, notification } = req.body;
    
    if (signup !== undefined) eventSettings.templates.signup = signup;
    if (notification !== undefined) eventSettings.templates.notification = notification;
    
    res.json(eventSettings);
  } catch (error) {
    console.error('Error updating templates:', error);
    res.status(500).json({ message: 'Failed to update templates' });
  }
});

// ==========================================
// API ENDPOINTS
// ==========================================

// Get all attendees
app.get('/api/attendees', (req, res) => {
  res.json(attendees);
});

// Create new attendee
app.post('/api/attendees', async (req, res) => {
  try {
    const { name, groupSize, email, status, registeredAt } = req.body;

    // Validation
    if (!name || !name.trim()) {
      return res.status(400).json({ message: 'Name is required' });
    }

    if (!groupSize || groupSize < 1 || groupSize > 10) {
      return res.status(400).json({ message: 'Group size must be between 1 and 10' });
    }

    // Create attendee object
    const attendee = {
      id: Date.now().toString(),
      name: name.trim(),
      groupSize: parseInt(groupSize, 10),
      email: email ? email.trim().toLowerCase() : null,
      status: status || 'waiting',
      registeredAt: registeredAt || new Date().toISOString(),
      position: attendees.filter(a => a.status === 'waiting').length + 1,
      confirmationEmailSentAt: null,
      emailNotifiedAt: null,
      seatedAt: null
    };

    // Add to storage
    attendees.push(attendee);

    // Send sign-up confirmation email asynchronously
    if (attendee.email && eventSettings.emailEnabled) {
      emailService.sendSignupConfirmation(attendee, eventSettings)
        .then(sent => {
          if (sent) {
            attendee.confirmationEmailSentAt = new Date().toISOString();
          }
        })
        .catch(error => {
          console.error('Error sending signup email:', error);
        });
    }

    // Return success response
    res.status(201).json(attendee);
  } catch (error) {
    console.error('Error creating attendee:', error);
    res.status(500).json({ message: 'Failed to create attendee' });
  }
});

// Get attendee by ID
app.get('/api/attendees/:id', (req, res) => {
  const attendee = attendees.find(a => a.id === req.params.id);
  if (!attendee) {
    return res.status(404).json({ message: 'Attendee not found' });
  }
  res.json(attendee);
});

// Update attendee status (e.g., seated)
app.patch('/api/attendees/:id', (req, res) => {
  try {
    const attendee = attendees.find(a => a.id === req.params.id);
    if (!attendee) {
      return res.status(404).json({ message: 'Attendee not found' });
    }

    const { status, seatedAt, emailNotifiedAt } = req.body;
    if (status) {
      attendee.status = status;
    }
    if (seatedAt) {
      attendee.seatedAt = seatedAt;
    }
    if (emailNotifiedAt) {
      attendee.emailNotifiedAt = emailNotifiedAt;
    }

    res.json(attendee);
  } catch (error) {
    console.error('Error updating attendee:', error);
    res.status(500).json({ message: 'Failed to update attendee' });
  }
});

// Send notification email to attendee
app.post('/api/attendees/:id/notify', async (req, res) => {
  try {
    const attendee = attendees.find(a => a.id === req.params.id);
    if (!attendee) {
      return res.status(404).json({ message: 'Attendee not found' });
    }

    if (!attendee.email) {
      return res.status(400).json({ message: 'No email address provided' });
    }

    if (!eventSettings.emailEnabled) {
      return res.status(400).json({ message: 'Email notifications are disabled' });
    }

    if (attendee.emailNotifiedAt) {
      return res.status(400).json({ message: 'Email already sent to this attendee' });
    }

    // Send email
    const sent = await emailService.sendNotificationEmail(attendee, eventSettings);
    
    if (sent) {
      attendee.emailNotifiedAt = new Date().toISOString();
      res.json({ message: 'Email sent successfully', attendee });
    } else {
      res.status(500).json({ message: 'Failed to send email' });
    }
  } catch (error) {
    console.error('Error sending notification email:', error);
    res.status(500).json({ message: 'Failed to send notification' });
  }
});

// Delete attendee
app.delete('/api/attendees/:id', (req, res) => {
  const index = attendees.findIndex(a => a.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ message: 'Attendee not found' });
  }

  const deleted = attendees.splice(index, 1);
  res.json(deleted[0]);
});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, () => {
  console.log(`Event Seating Dashboard running on http://localhost:${PORT}`);
  console.log(`Dashboard: http://localhost:${PORT}/`);
  console.log(`Settings: http://localhost:${PORT}/settings`);
  console.log(`Signup: http://localhost:${PORT}/signup`);
  console.log(`Public Waiting List: http://localhost:${PORT}/waitlist`);
});
