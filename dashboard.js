/**
 * Dashboard Backend Integration
 * Fetches real-time attendee data and manages seating
 */

class Dashboard {
    constructor() {
        this.attendees = [];
        this.updateInterval = null;
        this.init();
    }

    init() {
        this.attachEventListeners();
        this.loadData();
        // Auto-refresh every 5 seconds
        this.updateInterval = setInterval(() => this.loadData(), 5000);
    }

    attachEventListeners() {
        const refreshBtn = document.getElementById('refreshWaitlist');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => this.refresh());
        }
    }

    async loadData() {
        try {
            const response = await fetch('/api/attendees');
            if (!response.ok) {
                console.error('Failed to fetch attendees:', response.statusText);
                return;
            }

            this.attendees = await response.json();
            this.updateMetrics();
            this.updateWaitingList();
            this.updateSeatedList();
        } catch (error) {
            console.error('Error loading data:', error);
        }
    }

    updateMetrics() {
        const waiting = this.attendees.filter(a => a.status === 'waiting').length;
        const seated = this.attendees.filter(a => a.status === 'seated').length;
        const totalWaitingGroups = this.attendees.filter(a => a.status === 'waiting').length;

        // Update metric values
        const metricCards = document.querySelectorAll('.metric-value');
        if (metricCards[0]) metricCards[0].textContent = waiting;
        if (metricCards[1]) metricCards[1].textContent = seated;
        if (metricCards[2]) metricCards[2].textContent = totalWaitingGroups;
    }

    calculateWaitTime(registeredAt) {
        const now = new Date();
        const registered = new Date(registeredAt);
        const diffMs = now - registered;
        const diffMins = Math.floor(diffMs / 60000);

        if (diffMins < 1) return 'just now';
        if (diffMins < 60) return `${diffMins} min`;
        
        const diffHours = Math.floor(diffMins / 60);
        return `${diffHours}h ${diffMins % 60}m`;
    }

    formatTime(isoString) {
        const date = new Date(isoString);
        return date.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true
        });
    }

    updateWaitingList() {
        const tbody = document.getElementById('waitlistTableBody');
        const waiting = this.attendees
            .filter(a => a.status === 'waiting')
            .sort((a, b) => new Date(a.registeredAt) - new Date(b.registeredAt));

        if (waiting.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="6" style="text-align: center; padding: 32px; color: #8b92a6;">No one waiting</td></tr>';
            return;
        }

        tbody.innerHTML = waiting.map((attendee, index) => {
            const waitTime = this.calculateWaitTime(attendee.registeredAt);
            const hasPhone = attendee.phone && attendee.phone.trim();
            const hasEmail = attendee.email && attendee.email.trim();

            return `
                <tr class="waitlist-row" data-id="${attendee.id}">
                    <td><span class="position-badge">${index + 1}</span></td>
                    <td><span class="attendee-name">${this.escapeHtml(attendee.name)}</span></td>
                    <td><div class="group-size">${attendee.groupSize}</div></td>
                    <td><span class="wait-time">${waitTime}</span></td>
                    <td>
                        <div class="contact-icons">
                            ${hasEmail ? `<div class="contact-icon" title="${this.escapeHtml(attendee.email)}" onclick="dashboard.copyToClipboard('${this.escapeHtml(attendee.email)}')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="M6 8l6 4 6-4"></path></svg></div>` : ''}
                            ${hasPhone ? `<div class="contact-icon" title="${this.escapeHtml(attendee.phone)}" onclick="dashboard.copyToClipboard('${this.escapeHtml(attendee.phone)}')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg></div>` : ''}
                        </div>
                    </td>
                    <td>
                        <div style="display: flex; gap: 8px;">
                            <button class="seat-btn" onclick="dashboard.seatAttendee('${attendee.id}', '${this.escapeHtml(attendee.name)}')">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <polyline points="20 6 9 17 4 12"></polyline>
                                </svg>
                                Seat
                            </button>
                            <button class="notify-btn ${attendee.emailNotifiedAt ? 'notified' : ''}" onclick="dashboard.notifyAttendee('${attendee.id}', '${this.escapeHtml(attendee.name)}', '${attendee.email || ''}')" ${attendee.emailNotifiedAt ? 'disabled' : ''}>
                                ${attendee.emailNotifiedAt ? 'Notified' : 'Notify'}
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    updateSeatedList() {
        const container = document.getElementById('seatedList');
        const seated = this.attendees
            .filter(a => a.status === 'seated')
            .sort((a, b) => new Date(b.seatedAt) - new Date(a.seatedAt));

        if (seated.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <p class="empty-text">No one seated yet</p>
                </div>
            `;
            return;
        }

        container.innerHTML = seated.map((attendee) => {
            const seatedTime = attendee.seatedAt ? this.formatTime(attendee.seatedAt) : 'Unknown';
            const personText = attendee.groupSize === 1 ? 'person' : 'people';

            return `
                <div class="attendee-card">
                    <div class="attendee-info">
                        <h3 class="attendee-name">${this.escapeHtml(attendee.name)}</h3>
                        <p class="attendee-time">Seated at ${seatedTime}</p>
                    </div>
                    <span class="attendee-badge ${attendee.groupSize === 1 ? 'badge-1person' : 'badge-2people'}">
                        ${attendee.groupSize} ${personText}
                    </span>
                </div>
            `;
        }).join('');
    }

    async seatAttendee(attendeeId, attendeeName) {
        const btn = event.target.closest('.seat-btn');
        if (!btn) return;

        // Show confirmation
        const confirmSeat = confirm(`Seat ${attendeeName}?`);
        if (!confirmSeat) return;

        btn.disabled = true;
        btn.textContent = 'Seating...';

        try {
            const response = await fetch(`/api/attendees/${attendeeId}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    status: 'seated',
                    seatedAt: new Date().toISOString()
                })
            });

            if (!response.ok) {
                throw new Error('Failed to seat attendee');
            }

            // Reload data
            await this.loadData();
        } catch (error) {
            console.error('Error seating attendee:', error);
            alert('Failed to seat attendee. Please try again.');
            btn.disabled = false;
            btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg> Seat';
        }
    }

    async notifyAttendee(attendeeId, attendeeName, email) {
        if (!email || email.trim() === '') {
            alert(`${attendeeName} has no email address on file`);
            return;
        }

        const btn = event.target.closest('.notify-btn');
        if (!btn || btn.disabled) return;

        const confirmed = confirm(`Send notification email to ${attendeeName}?`);
        if (!confirmed) return;

        btn.disabled = true;
        btn.textContent = 'Sending...';

        try {
            const response = await fetch(`/api/attendees/${attendeeId}/notify`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                }
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.message || 'Failed to send email');
            }

            // Reload data to update UI
            await this.loadData();
        } catch (error) {
            console.error('Error sending notification:', error);
            alert(`Failed to send email: ${error.message}`);
            btn.disabled = false;
            btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><path d="M21 21l-4.35-4.35"></path></svg> Notify';
        }
    }

    refresh() {
        const btn = document.getElementById('refreshWaitlist');
        if (btn) {
            btn.style.animation = 'spin 1s linear';
            setTimeout(() => {
                btn.style.animation = '';
            }, 1000);
        }
        this.loadData();
    }

    copyToClipboard(text) {
        navigator.clipboard.writeText(text).then(() => {
            // Show toast notification
            const toast = document.createElement('div');
            toast.style.cssText = `
                position: fixed;
                bottom: 20px;
                right: 20px;
                background: #22c55e;
                color: white;
                padding: 12px 16px;
                border-radius: 8px;
                font-size: 14px;
                z-index: 1000;
                animation: slideIn 0.3s ease;
            `;
            toast.textContent = 'Copied to clipboard';
            document.body.appendChild(toast);
            setTimeout(() => toast.remove(), 2000);
        });
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    destroy() {
        if (this.updateInterval) {
            clearInterval(this.updateInterval);
        }
    }
}

// Initialize dashboard when DOM is ready
let dashboard;
document.addEventListener('DOMContentLoaded', () => {
    dashboard = new Dashboard();
});

// Add spin animation
const style = document.createElement('style');
style.textContent = `
    @keyframes spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
    }
    @keyframes slideIn {
        from { transform: translateY(100px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
    }
`;
document.head.appendChild(style);

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    if (dashboard) dashboard.destroy();
});
