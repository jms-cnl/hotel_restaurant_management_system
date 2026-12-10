import { reportMeaningfulActivity } from "../api";
import { useAnyDirtyForm } from "../dirtyForm";

export function SessionWarning() {
    async function continueSession() {
        try {
            await reportMeaningfulActivity();
        } catch {
            // A 401 expires the session through the existing API event; otherwise leave the warning visible.
        }
    }

    return <div className="alert error" role="status">
        Your session will expire in two minutes due to inactivity. Save your work.
        <UnsavedChangesWarning />
        <button type="button" onClick={continueSession}>Continue</button>
    </div>;
}

function UnsavedChangesWarning() {
    return useAnyDirtyForm() ? <span> Unsaved changes will be lost.</span> : null;
}
