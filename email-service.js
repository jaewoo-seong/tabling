const { Resend } = require('resend');

/**
 * Email Service
 * Handles sending emails via Resend API
 */

class EmailService {
    constructor() {
        this.resend = null;
        this.senderEmail = 'onboarding@resend.dev'; // Use verified domain in production
        this.init();
    }

    init() {
        // Resend API key configured directly
        const apiKey = 're_76LjB9dg_KYg3mvEYK2mtE6pwtxBj5FND';

        try {
            this.resend = new Resend(apiKey);
            console.log('Email service initialized with Resend');
        } catch (err) {
            console.error('Failed to initialize email service:', err);
        }
    }

    isConfigured() {
        return this.resend !== null;
    }

    /**
     * Render template with variables
     */
    renderTemplate(template, variables) {
        let rendered = template;
        Object.keys(variables).forEach(key => {
            const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
            rendered = rendered.replace(regex, variables[key]);
        });
        return rendered;
    }

    /**
     * Send sign-up confirmation email
     */
    async sendSignupConfirmation(attendee, eventName, eventLocation, eventId) {
        if (!attendee.email) return false;

        if (!this.isConfigured()) {
            console.log('Email service not configured; skipping send');
            return false;
        }

        try {
            const template = this.getDefaultTemplate('signup');
            const waitlistLink = `https://tabling-production-2a0a.up.railway.app/event/${eventId}/waitlist`;
            const body = this.renderTemplate(template, {
                event_name: eventName || 'Event',
                event_location: eventLocation || 'Location TBD',
                group_name: attendee.name,
                group_size: attendee.groupSize,
                waitlist_link: waitlistLink
            });

            const { data, error } = await this.resend.emails.send({
                from: this.senderEmail,
                to: [attendee.email],
                subject: `Welcome to ${eventName || 'Event'} - Sign Up Confirmed`,
                text: body,
                html: this.convertToHtml(body)
            });

            if (error) {
                throw error;
            }

            console.log(`Sign-up confirmation email sent to ${attendee.email}`, data.id);
            return true;
        } catch (error) {
            console.error(`Failed to send sign-up confirmation email to ${attendee.email}:`, error);
            return false;
        }
    }

    /**
     * Send "called soon" notification email
     */
    async sendNotificationEmail(attendee, eventName, eventLocation, eventId) {
        if (!attendee.email) return false;

        if (!this.isConfigured()) {
            console.log('Email service not configured; skipping send');
            return false;
        }

        try {
            const template = this.getDefaultTemplate('notification');
            const waitlistLink = `https://tabling-production-2a0a.up.railway.app/event/${eventId}/waitlist`;
            const body = this.renderTemplate(template, {
                event_name: eventName || 'Event',
                event_location: eventLocation || 'Location TBD',
                group_name: attendee.name,
                group_size: attendee.groupSize,
                waitlist_link: waitlistLink
            });

            const { data, error } = await this.resend.emails.send({
                from: this.senderEmail,
                to: [attendee.email],
                subject: `${eventName || 'Event'} - Your Table is Ready!`,
                text: body,
                html: this.convertToHtml(body)
            });

            if (error) {
                throw error;
            }

            console.log(`Notification email sent to ${attendee.email}`, data.id);
            return true;
        } catch (error) {
            console.error(`Failed to send notification email to ${attendee.email}:`, error);
            return false;
        }
    }

    /**
     * Convert plain text to simple HTML
     */
    convertToHtml(text) {
        return `
            <html>
                <head>
                    <meta charset="utf-8">
                    <style>
                        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
                        p { margin: 12px 0; }
                    </style>
                </head>
                <body>
                    ${text.split('\n').map(line => `<p>${this.escapeHtml(line)}</p>`).join('')}
                </body>
            </html>
        `;
    }

    escapeHtml(text) {
        const map = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        };
        return text.replace(/[&<>"']/g, m => map[m]);
    }

    getDefaultTemplate(templateKey) {
        const templates = {
            signup: `Hello {{group_name}},

Thank you for joining the waiting list for {{event_name}}!

Your reservation is confirmed. We'll notify you when your table is ready.

Party Size: {{group_size}}
Event: {{event_name}}
Location: {{event_location}}

You can check your position in the waiting list at:
{{waitlist_link}}

Please keep your phone handy for notifications.

See you soon!

The {{event_name}} Team`,
            notification: `Hello {{group_name}},

Great news! Your table at {{event_name}} is ready!

Please come to the host stand now. We'll be holding your table for the next 10 minutes.

Party Size: {{group_size}}
Location: {{event_location}}

View the current waiting list:
{{waitlist_link}}

Thank you for your patience!

The {{event_name}} Team`
        };
        return templates[templateKey] || '';
    }
}

module.exports = new EmailService();

