const nodemailer = require('nodemailer');

/**
 * Email Service
 * Handles sending emails via Gmail SMTP
 */

class EmailService {
    constructor() {
        this.transporter = null;
        this.init();
    }

    init() {
        // Only initialize if email credentials are configured
        // Prefer environment variables but allow configuration at runtime
        const envUser = process.env.SMTP_USER;
        const envPass = process.env.SMTP_PASSWORD;
        const envHost = process.env.SMTP_HOST;
        const envPort = process.env.SMTP_PORT;

        if (envUser && envPass) {
            try {
                this.configure({ host: envHost, port: envPort, user: envUser, pass: envPass }, process.env.SMTP_USER);
                console.log('Email service initialized from environment variables');
            } catch (err) {
                console.error('Failed to initialize email service from env:', err);
            }
        } else {
            console.warn('Email service: SMTP credentials not configured in environment. Configure via settings to enable email sending.');
        }
    }

    /**
     * Configure SMTP transporter from given config object
     * config: { host, port, user, pass, secure }
     */
    configure(config = {}, senderEmail) {
        if (!config || !config.user || !config.pass) {
            this.transporter = null;
            this.senderEmail = senderEmail || process.env.SMTP_USER || null;
            console.warn('Email service: incomplete SMTP configuration; transporter disabled');
            return false;
        }

        const host = config.host || 'smtp.gmail.com';
        const port = parseInt(config.port, 10) || 587;
        const secure = !!config.secure; // true for 465, false for 587

        this.transporter = nodemailer.createTransport({
            host,
            port,
            secure,
            auth: {
                user: config.user,
                pass: config.pass
            }
        });

        this.senderEmail = senderEmail || config.user || process.env.SMTP_USER;
        console.log('Email service configured with host', host, 'user', config.user);
        return true;
    }

    isConfigured() {
        return this.transporter !== null;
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
    async sendSignupConfirmation(attendee, settings) {
        if (!settings.emailEnabled) {
            console.log(`Email skipped for ${attendee.email}: emails disabled in settings`);
            return false;
        }

        if (!attendee.email) return false;

        if (!this.isConfigured()) {
            console.log('Email service not configured; skipping send');
            return false;
        }

        try {
            const template = settings.templates?.signup || this.getDefaultTemplate('signup');
            const body = this.renderTemplate(template, {
                event_name: settings.eventName || 'Event',
                group_name: attendee.name
            });

            const result = await this.transporter.sendMail({
                from: settings.senderEmail || this.senderEmail || process.env.SMTP_USER,
                to: attendee.email,
                subject: `Welcome to ${settings.eventName || 'Event'} - Sign Up Confirmed`,
                text: body,
                html: this.convertToHtml(body)
            });

            console.log(`Sign-up confirmation email sent to ${attendee.email}`, result.messageId);
            return true;
        } catch (error) {
            console.error(`Failed to send sign-up confirmation email to ${attendee.email}:`, error);
            return false;
        }
    }

    /**
     * Send "called soon" notification email
     */
    async sendNotificationEmail(attendee, settings) {
        if (!settings.emailEnabled) {
            console.log(`Email skipped for ${attendee.email}: emails disabled in settings`);
            return false;
        }

        if (!attendee.email) return false;

        if (!this.isConfigured()) {
            console.log('Email service not configured; skipping send');
            return false;
        }

        try {
            const template = settings.templates?.notification || this.getDefaultTemplate('notification');
            const body = this.renderTemplate(template, {
                event_name: settings.eventName || 'Event',
                group_name: attendee.name
            });

            const result = await this.transporter.sendMail({
                from: settings.senderEmail || this.senderEmail || process.env.SMTP_USER,
                to: attendee.email,
                subject: `${settings.eventName || 'Event'} - Your Table is Ready!`,
                text: body,
                html: this.convertToHtml(body)
            });

            console.log(`Notification email sent to ${attendee.email}`, result.messageId);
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

Your reservation is confirmed and you'll be notified when your table is ready. Please check your email for updates.

See you soon!`,
            notification: `Hello {{group_name}},

Great news! Your table at {{event_name}} is almost ready. Please come to the counter now.

Thank you!`
        };
        return templates[templateKey] || '';
    }
}

module.exports = new EmailService();
