import { passwordErrors, passwordRequirements } from "../passwordPolicy";

const markers = { idle: "•", met: "✓", unmet: "!" } as const;

export function PasswordRequirements({ password }: { password: string }) {
    const errors = passwordErrors(password);
    return <div className="password-guidance"><strong>Password must contain:</strong><ul>{passwordRequirements.map(requirement => {
        const state = !password ? "idle" : errors.includes(requirement) ? "unmet" : "met";
        const className = state === "idle" ? "requirement-idle" : state === "met" ? "requirement-met" : "requirement-missing";
        return <li className={className} data-state={state} key={requirement}><span className="requirement-mark" aria-hidden="true">{markers[state]}</span><span>{requirement}</span>{state !== "idle" && <span className="visually-hidden">{state === "met" ? " (met)" : " (not met)"}</span>}</li>;
    })}</ul></div>;
}
