import { useState } from "react";
import { mockPaymentErrors, mockPaymentResult, type MockPaymentResult, type MockPaymentValue } from "../mockPayment";

export function MockPaymentStep({ amount, value, error, onChange, onPay }: {
    amount: number; value: MockPaymentValue; error: string; onChange: (value: MockPaymentValue) => void; onPay: (result: MockPaymentResult) => Promise<void>;
}) {
    const [touched, setTouched] = useState<Record<string, boolean>>({});
    const [processing, setProcessing] = useState(false);
    const validation = mockPaymentErrors(value);
    const update = (field: keyof MockPaymentValue, next: string) => onChange({ ...value, [field]: next });
    const pay = async () => {
        if (Object.values(validation).some(Boolean) || processing) return;
        setProcessing(true);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        try { await onPay(mockPaymentResult(value.cardNumber)); }
        finally { setProcessing(false); }
    };
    const field = (name: keyof MockPaymentValue, label: string, type = "text", autoComplete?: string) => <label>{label}<input type={type} value={value[name]} autoComplete={autoComplete} onChange={(event) => update(name, event.target.value)} onBlur={() => setTouched({ ...touched, [name]: true })} aria-invalid={Boolean(touched[name] && validation[name])} />{touched[name] && validation[name] && <small role="alert">{validation[name]}</small>}</label>;
    return <section className="booking-form mock-payment-step" aria-label="Mock payment"><p className="eyebrow">Mock payment: no real charge</p><h2>Payment · ₱{amount.toLocaleString("en-PH")}</h2>
        {error && <p className="booking-error" role="alert">{error}</p>}
        {field("cardholderName", "Cardholder name", "text", "cc-name")}
        {field("cardNumber", "Card number", "text", "cc-number")}
        <div className="booking-form-row">{field("expiry", "Expiry (MM/YY)", "text", "cc-exp")}{field("cvc", "CVC", "password", "cc-csc")}</div>
        <button type="button" className="booking-submit-button" disabled={Object.values(validation).some(Boolean) || processing} onClick={() => void pay()}>{processing ? "Processing…" : `Pay ₱${amount.toLocaleString("en-PH")}`}</button>
    </section>;
}
