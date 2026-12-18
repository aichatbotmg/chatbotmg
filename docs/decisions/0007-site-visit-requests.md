# 0007: Site visits are requests

**Decision:** The chatbot only creates `site_visit_requests` with status `requested` (enforced by
RLS for the runtime role). Wording must say "request received; our team will contact you".
`scheduled` is set by staff. No payments or bookings through the chatbot.
