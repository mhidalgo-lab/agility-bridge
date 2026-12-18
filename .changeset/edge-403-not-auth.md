---
'agility-bridge': patch
---

A 403 answered with a web page (a firewall, WAF or IP allowlist in front of the Agility instance) is now reported as
`AB_AGILITY_UNAVAILABLE` with a hint about the network, not as `AB_AGILITY_AUTH`. It no longer marks a working
credential invalid or tells the owner to replace a token that was never checked. Agility's own 403 is unchanged.
