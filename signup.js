/**
 * Signup Flow State Management
 */
class SignupFlow {
    constructor() {
        this.state = {
            name: '',
            groupSize: 1,
            email: ''
        };
        this.currentStep = 1;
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

        // Step 2: Group Size
        const groupSizeInput = document.getElementById('groupSizeInput');
        const groupSizeDecrease = document.getElementById('groupSizeDecrease');
        const groupSizeIncrease = document.getElementById('groupSizeIncrease');
        const step2Back = document.getElementById('step2-back');
        const step2Next = document.getElementById('step2-next');

        groupSizeInput.addEventListener('input', (e) => {
            let value = parseInt(e.target.value, 10);
            if (isNaN(value) || value < 1) value = 1;
            if (value > 10) value = 10;
            e.target.value = value;
            this.updateState('groupSize', value);
        });

        groupSizeDecrease.addEventListener('click', (e) => {
            e.preventDefault();
            let current = parseInt(groupSizeInput.value, 10);
            if (current > 1) {
                current--;
                groupSizeInput.value = current;
                this.updateState('groupSize', current);
            }
        });

        groupSizeIncrease.addEventListener('click', (e) => {
            e.preventDefault();
            let current = parseInt(groupSizeInput.value, 10);
            if (current < 10) {
                current++;
                groupSizeInput.value = current;
                this.updateState('groupSize', current);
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

        step3Back.addEventListener('click', () => this.goToStep(2));
        step3Submit.addEventListener('click', () => this.handleSubmit());

        // Confirmation Page
        const confirmationRestart = document.getElementById('confirmation-restart');
        const confirmationWaitlist = document.getElementById('confirmation-waitlist');

        confirmationRestart.addEventListener('click', () => this.restart());
        confirmationWaitlist.addEventListener('click', () => {
            window.location.href = '/waitlist';
        });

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
                document.getElementById('groupSizeInput').value = this.state.groupSize;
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
        const nextStep = document.getElementById(`step-${stepNumber}`) || document.getElementById('confirmation');
        if (nextStep) {
            nextStep.classList.add('active');
            this.currentStep = stepNumber;
            this.updateProgressIndicator(stepNumber);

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
        const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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
            document.getElementById('emailError').textContent = 'Please enter a valid email address';
            isValid = false;
        }

        if (!isValid) return;

        // Show loading
        this.showLoading();

        try {
            const response = await fetch('/api/attendees', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    name: this.state.name.trim(),
                    groupSize: this.state.groupSize,
                    email: this.state.email.trim().toLowerCase() || null,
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
        document.getElementById('groupSizeInput').value = 1;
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
