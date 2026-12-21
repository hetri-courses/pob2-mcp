# PoB 2 bridge

Run `npm run setup` from the repo root after changing handlers. It copies API into the pinned .engine checkout and adapts the desktop Lua syntax for LuaJIT. API/Start.lua loads the upstream HeadlessWrapper.lua before our JSON handlers.

The older wrapper in this folder is a historical reference. Do not copy it into PoB. Test with `npm run test:engine` and `npm run test:dashboard`.
