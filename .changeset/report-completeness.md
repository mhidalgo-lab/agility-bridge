---
'agility-bridge': patch
---

`quality_scan` and `get_asset_history` no longer look complete when something was left out. `quality_scan` says so when
stories and defects together exceed the 50 items it lists, `scanned` and `levels` now count every item scored, and it reads
as much text as `work_item_quality` (20,000 characters instead of 4,000), so both give the same score.
`get_asset_history` sets `partial` when versions were not read or have no usable timestamp, and no longer shows the oldest
version it kept as the first one.
