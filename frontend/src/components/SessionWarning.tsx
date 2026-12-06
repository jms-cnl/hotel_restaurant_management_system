import { reportMeaningfulActivity } from "../api";

export function SessionWarning() {
    async function continueSession() {
        try {
            await reportMeaningfulActivity();
            window.dispatchEvent(new Event("hrms:activity"));
        } catch {
            // A 401 expires the session through the existing API event; otherwise leave the warning visible.
        }
    }

    return <div className="alert error" role="status">
        Your session will expire in two minutes due to inactivity. Save your work.
        <button type="button" onClick={continueSession}>Continue</button>
    </div>;
}
