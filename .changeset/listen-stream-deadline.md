---
"agility-bridge": patch
---

HTTP server and Cloudflare Worker (P9-33): a `subscriptions/listen` stream that reaches the 180 s exchange deadline is now closed cleanly instead of failing with a `deadline` error. Clients reconnect as before, but Workers Observability no longer records an unhandled exception and a warning for every listen stream. Any other response cut at the deadline still fails with an error, and the deadline now ends an exchange (and its span) once.
