/**
 * Signup Flow State Management
 */

// Get event ID from URL
const eventId = window.location.pathname.split('/')[2];
let maxGroupSize = 10;

// Load event info
async function loadEventInfo() {
    try {
        const response = await fetch(`/api/event/${eventId}/info`);
        if (response.ok) {
            const event = await response.json();
            document.getElementById('eventTitle').textContent = event.eventName;
            document.title = `${event.eventName} - Join Waiting List`;
            maxGroupSize = event.maxGroupSize || 10;
            generateGroupSizeButtons(maxGroupSize);
        }
    } catch (error) {
        console.error('Error loading event info:', error);
    }
}

// Generate group size buttons
function generateGroupSizeButtons(max) {
    const container = document.getElementById('groupSizeButtons');
    container.innerHTML = '';
    for (let i = 1; i <= max; i++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'group-size-btn' + (i === 1 ? ' active' : '');
        btn.dataset.size = i;
        btn.textContent = i;
        container.appendChild(btn);
    }
}

// Load event info on page load
document.addEventListener('DOMContentLoaded', loadEventInfo);

class SignupFlow {
    constructor() {
        this.state = {
            name: '',
            groupSize: 1,
            email: ''
        };
        this.currentStep = 1;
        this.eventId = eventId;
        this.init();
    }

    init() {
        this.attachEventListeners();
        this.loadStateFromStorage();
    }

    attachEventListeners() {
        // Step 1: Name Entry
        const nameInput = document.getElementById('nameInput');
        const step1Next = document.getElementById('step1-next');

        nameInput.addEventListener('input', (e) => {
            this.updateState('name', e.target.value);
            step1Next.disabled = e.target.value.trim() === '';
        });

        step1Next.addEventListener('click', () => this.goToStep(2));

        // Step 2: Group Size (button clicks)
        const step2Back = document.getElementById('step2-back');
        const step2Next = document.getElementById('step2-next');

        document.getElementById('groupSizeButtons').addEventListener('click', (e) => {
            if (e.target.classList.contains('group-size-btn')) {
                document.querySelectorAll('.group-size-btn').forEach(b => b.classList.remove('active'));
                e.target.classList.add('active');
                const size = parseInt(e.target.dataset.size, 10);
                this.updateState('groupSize', size);
            }
        });

        step2Back.addEventListener('click', () => this.goToStep(1));
        step2Next.addEventListener('click', () => this.goToStep(3));

        // Step 3: Contact Information
        const emailInput = document.getElementById('emailInput');
        const step3Back = document.getElementById('step3-back');
        const step3Submit = document.getElementById('step3-submit');

        emailInput.addEventListener('input', (e) => {
            this.updateState('email', e.target.value);
            this.clearError('emailError');
        });

        // Domain buttons
        const domainButtons = document.querySelectorAll('.domain-btn');
        domainButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                domainButtons.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });

        step3Back.addEventListener('click', () => this.goToStep(2));
        step3Submit.addEventListener('click', () => this.handleSubmit());

        // Confirmation Page
        const confirmationRestart = document.getElementById('confirmation-restart');

        confirmationRestart.addEventListener('click', () => this.restart());

        // Error Banner
        const errorClose = document.getElementById('errorClose');
        errorClose.addEventListener('click', () => this.hideError());
    }

    updateState(field, value) {
        this.state[field] = value;
        this.saveStateToStorage();
    }

    saveStateToStorage() {
        sessionStorage.setItem('signupState', JSON.stringify(this.state));
    }

    loadStateFromStorage() {
        const stored = sessionStorage.getItem('signupState');
        if (stored) {
            try {
                this.state = JSON.parse(stored);
                // Restore input values
                document.getElementById('nameInput').value = this.state.name;
                document.querySelectorAll('.group-size-btn').forEach(btn => {
                    btn.classList.toggle('active', parseInt(btn.dataset.size) === this.state.groupSize);
                });
                document.getElementById('emailInput').value = this.state.email;

                // Update button states
                document.getElementById('step1-next').disabled = !this.state.name.trim();
            } catch (e) {
                console.error('Failed to load state:', e);
            }
        }
    }

    goToStep(stepNumber) {
        // Hide current step
        document.querySelectorAll('.step-section').forEach(section => {
            section.classList.remove('active');
        });

        // Show next step
        let nextStep;
        if (stepNumber === 'confirmation') {
            nextStep = document.getElementById('confirmation');
        } else {
            nextStep = document.getElementById(`step-${stepNumber}`);
        }
        
        if (nextStep) {
            nextStep.classList.add('active');
            this.currentStep = stepNumber;
            
            // Only update progress for numbered steps
            if (typeof stepNumber === 'number') {
                this.updateProgressIndicator(stepNumber);
            }

            // Scroll to top
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    updateProgressIndicator(stepNumber) {
        document.querySelectorAll('.progress-step').forEach(step => {
            const stepNum = parseInt(step.dataset.step, 10);
            if (stepNum < stepNumber) {
                step.classList.remove('active');
                step.classList.add('completed');
            } else if (stepNum === stepNumber) {
                step.classList.add('active');
                step.classList.remove('completed');
            } else {
                step.classList.remove('active', 'completed');
            }
        });
    }

    validateEmail(email) {
        if (!email) return true; // Optional field
        // Validate username only - no spaces or @ symbols, alphanumeric with dots/underscores/hyphens
        const regex = /^[a-zA-Z0-9._-]+$/;
        return regex.test(email);
    }

    showError(message) {
        const errorBanner = document.getElementById('errorBanner');
        const errorText = document.getElementById('errorText');
        errorText.textContent = message;
        errorBanner.classList.add('visible');
    }

    hideError() {
        const errorBanner = document.getElementById('errorBanner');
        errorBanner.classList.remove('visible');
    }

    clearError(fieldId) {
        const errorElement = document.getElementById(fieldId);
        if (errorElement) {
            errorElement.textContent = '';
        }
    }

    async handleSubmit() {
        // Validate contact fields
        let isValid = true;

        if (this.state.email && !this.validateEmail(this.state.email)) {
            document.getElementById('emailError').textContent = 'Please enter a valid username (letters, numbers, dots, underscores, hyphens only)';
            isValid = false;
        }

        if (!isValid) return;

        // Show loading
        this.showLoading();

        try {
            // Combine email username + domain
            let email = this.state.email.trim().toLowerCase();
            if (email) {
                const activeBtn = document.querySelector('.domain-btn.active');
                const domain = activeBtn ? activeBtn.dataset.domain : 'depauw.edu';
                email = email + '@' + domain;
            }

            const response = await fetch(`/api/event/${this.eventId}/attendees`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    name: this.state.name.trim(),
                    groupSize: this.state.groupSize,
                    email: email || null,
                    status: 'waiting',
                    registeredAt: new Date().toISOString()
                })
            });

            this.hideLoading();

            if (!response.ok) {
                const error = await response.json();
                this.showError(error.message || 'Failed to join waiting list. Please try again.');
                return;
            }

            const data = await response.json();

            // Clear stored state
            sessionStorage.removeItem('signupState');

            // Show confirmation with attendee details
            this.showConfirmation(data);
        } catch (error) {
            this.hideLoading();
            console.error('Submission error:', error);
            this.showError('An error occurred. Please check your connection and try again.');
        }
    }

    showConfirmation(attendeeData) {
        const confirmationDetails = document.getElementById('confirmationDetails');
        confirmationDetails.innerHTML = `
            <strong>Name:</strong> ${attendeeData.name} | 
            <strong>Group Size:</strong> ${attendeeData.groupSize}
        `;
        this.goToStep('confirmation');

        // Auto-restart after 3 seconds
        setTimeout(() => {
            this.restart();
        }, 3000);
    }

    showLoading() {
        document.getElementById('loadingOverlay').classList.add('visible');
    }

    hideLoading() {
        document.getElementById('loadingOverlay').classList.remove('visible');
    }

    restart() {
        // Clear state
        this.state = {
            name: '',
            groupSize: 1,
            email: ''
        };
        sessionStorage.removeItem('signupState');

        // Reset form
        document.getElementById('nameInput').value = '';
        document.querySelectorAll('.group-size-btn').forEach((b, i) => {
            b.classList.toggle('active', i === 0);
        });
        document.getElementById('emailInput').value = '';
        document.getElementById('step1-next').disabled = true;

        // Clear errors
        this.clearError('emailError');

        // Return to step 1
        this.goToStep(1);
    }
}

// Initialize signup flow when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    new SignupFlow();
});
