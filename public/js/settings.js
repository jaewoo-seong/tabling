/**
 * Settings Page Management
 */

class SettingsManager {
    constructor() {
        this.settings = {};
        this.init();
    }

    async init() {
        await this.loadSettings();
        this.attachEventListeners();
    }

    async loadSettings() {
        try {
            const response = await fetch('/api/settings');
            if (!response.ok) throw new Error('Failed to load settings');
            
            this.settings = await response.json();
            this.renderSettings();
        } catch (error) {
            console.error('Error loading settings:', error);
            this.showToast('Failed to load settings', 'error');
        }
    }

    renderSettings() {
        // Render event information
        document.getElementById('eventName').value = this.settings.eventName || '';
        document.getElementById('eventLocation').value = this.settings.location || '';

        // Render email settings
        document.getElementById('emailEnabled').checked = this.settings.emailEnabled !== false;
        document.getElementById('senderEmail').value = this.settings.senderEmail || '';

        // Show/hide sender email group based on email enabled
        const senderEmailGroup = document.getElementById('senderEmailGroup');
        if (this.settings.emailEnabled !== false) {
            senderEmailGroup.style.display = 'block';
        }

        // Render SMTP settings (if present)
        const smtp = this.settings.smtp || {};
        document.getElementById('smtpHost').value = smtp.host || '';
        document.getElementById('smtpPort').value = smtp.port || '';
        document.getElementById('smtpUser').value = smtp.user || '';
        document.getElementById('smtpPass').value = smtp.pass || '';
        document.getElementById('smtpSecure').checked = smtp.secure === true;
        const smtpGroup = document.getElementById('smtpGroup');
        if (this.settings.emailEnabled !== false) {
            smtpGroup.style.display = 'block';
        } else {
            smtpGroup.style.display = 'none';
        }

        // Render templates
        const signupTemplate = this.settings.templates?.signup || this.getDefaultTemplate('signup');
        const notificationTemplate = this.settings.templates?.notification || this.getDefaultTemplate('notification');

        document.getElementById('signupTemplate').value = signupTemplate;
        document.getElementById('notificationTemplate').value = notificationTemplate;
    }

    attachEventListeners() {
        document.getElementById('eventForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveEventSettings();
        });
        // Hook email settings form save
        const emailForm = document.getElementById('emailSettingsForm');
        if (emailForm) {
            emailForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.saveEmailConfig();
            });
        }
    }

    async saveEventSettings() {
        const eventName = document.getElementById('eventName').value.trim();
        const location = document.getElementById('eventLocation').value.trim();

        if (!eventName) {
            this.showToast('Event name is required', 'error');
            return;
        }

        try {
            const response = await fetch('/api/settings', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ eventName, location })
            });

            if (!response.ok) throw new Error('Failed to save settings');

            this.settings = await response.json();
            this.showToast('Event settings saved successfully', 'success');
        } catch (error) {
            console.error('Error saving settings:', error);
            this.showToast('Failed to save settings', 'error');
        }
    }

    updateEmailEnabled(enabled) {
        const senderEmailGroup = document.getElementById('senderEmailGroup');
        senderEmailGroup.style.display = enabled ? 'block' : 'none';
        
        this.updateEmailSetting('emailEnabled', enabled);
    }

    async updateEmailSetting(key, value) {
        try {
            const response = await fetch('/api/settings', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ [key]: value })
            });

            if (!response.ok) throw new Error('Failed to update settings');
            this.settings = await response.json();
        } catch (error) {
            console.error('Error updating settings:', error);
            this.showToast('Failed to update settings', 'error');
        }
    }

    async saveEmailConfig() {
        const senderEmail = document.getElementById('senderEmail').value.trim();
        const smtpHost = document.getElementById('smtpHost').value.trim();
        const smtpPort = parseInt(document.getElementById('smtpPort').value, 10) || undefined;
        const smtpUser = document.getElementById('smtpUser').value.trim();
        const smtpPass = document.getElementById('smtpPass').value;
        const smtpSecure = document.getElementById('smtpSecure').checked;

        const payload = {
            senderEmail: senderEmail || undefined,
            smtp: {
                host: smtpHost || undefined,
                port: smtpPort,
                user: smtpUser || undefined,
                pass: smtpPass || undefined,
                secure: smtpSecure
            }
        };

        try {
            const response = await fetch('/api/settings/smtp', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) throw new Error('Failed to save email configuration');

            this.settings = await response.json();
            this.showToast('Email configuration saved', 'success');
        } catch (error) {
            console.error('Error saving email config:', error);
            this.showToast('Failed to save email configuration', 'error');
        }
    }

    async saveTemplate(templateKey) {
        const textareaId = templateKey === 'signup' ? 'signupTemplate' : 'notificationTemplate';
        const content = document.getElementById(textareaId).value.trim();

        if (!content) {
            this.showToast('Template cannot be empty', 'error');
            return;
        }

        try {
            const response = await fetch('/api/settings/templates', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    [templateKey]: content
                })
            });

            if (!response.ok) throw new Error('Failed to save template');

            this.settings = await response.json();
            this.showToast('Template saved successfully', 'success');
        } catch (error) {
            console.error('Error saving template:', error);
            this.showToast('Failed to save template', 'error');
        }
    }

    resetTemplate(templateKey) {
        const confirmed = confirm('Reset to default template?');
        if (!confirmed) return;

        const defaultTemplate = this.getDefaultTemplate(templateKey);
        const textareaId = templateKey === 'signup' ? 'signupTemplate' : 'notificationTemplate';
        document.getElementById(textareaId).value = defaultTemplate;

        // Optionally auto-save
        this.saveTemplate(templateKey);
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

    showToast(message, type = 'info') {
        const toast = document.getElementById('toast');
        toast.textContent = message;
        toast.className = `toast ${type} visible`;

        setTimeout(() => {
            toast.classList.remove('visible');
        }, 3000);
    }
}

// Initialize settings manager
let settings;
document.addEventListener('DOMContentLoaded', () => {
    settings = new SettingsManager();
});
