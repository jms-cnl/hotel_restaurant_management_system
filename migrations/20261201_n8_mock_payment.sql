BEGIN;

ALTER TABLE public.reservation
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
  ADD COLUMN IF NOT EXISTS payment_reference text NULL;

ALTER TABLE public.combined_booking
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
  ADD COLUMN IF NOT EXISTS payment_reference text NULL;

CREATE OR REPLACE FUNCTION public.guard_mock_payment_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.payment_status NOT IN ('unpaid', 'paid') THEN
      RAISE EXCEPTION 'Payment status must be unpaid or paid on insert'
        USING ERRCODE = '23514';
    END IF;

    IF (NEW.payment_status = 'paid' AND NEW.payment_reference IS NULL)
      OR (NEW.payment_status = 'unpaid' AND NEW.payment_reference IS NOT NULL) THEN
      RAISE EXCEPTION 'Payment reference must match the inserted payment status'
        USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.payment_reference IS DISTINCT FROM OLD.payment_reference THEN
    RAISE EXCEPTION 'Payment reference is immutable'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status
    AND NOT (
      OLD.payment_status = 'paid'
      AND NEW.payment_status = 'refunded'
      AND NEW.status IN ('Rejected', 'Cancelled')
    ) THEN
    RAISE EXCEPTION 'Payment status can only change from paid to refunded after rejection or cancellation'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.payment_status = 'paid' AND NEW.status IN ('Rejected', 'Cancelled') THEN
    NEW.payment_status := 'refunded';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reservation_mock_payment_guard ON public.reservation;
CREATE TRIGGER reservation_mock_payment_guard
BEFORE INSERT OR UPDATE ON public.reservation
FOR EACH ROW EXECUTE FUNCTION public.guard_mock_payment_fields();

DROP TRIGGER IF EXISTS combined_booking_mock_payment_guard ON public.combined_booking;
CREATE TRIGGER combined_booking_mock_payment_guard
BEFORE INSERT OR UPDATE ON public.combined_booking
FOR EACH ROW EXECUTE FUNCTION public.guard_mock_payment_fields();

COMMIT;
