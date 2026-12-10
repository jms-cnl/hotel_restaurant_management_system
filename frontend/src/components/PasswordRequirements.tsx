import { passwordErrors, passwordRequirements } from "../passwordPolicy";

export function PasswordRequirements({ password }: { password: string }) {
    const errors = passwordErrors(password);
    return <div className="password-guidance"><strong>Password must contain:</strong><ul>{passwordRequirements.map(requirement => <li className={errors.includes(requirement) ? "requirement-missing" : "requirement-met"} key={requirement}>{requirement}</li>)}</ul></div>;
}
