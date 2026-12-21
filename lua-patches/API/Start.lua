-- Keep the upstream headless environment and load our handlers after init.
package.path = "./?.lua;../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path
POB_SCRIPT_DIR = "."
-- In headless mode upstream otherwise waits for keyboard input on failure.
local read = io.read
io.read = function() error(__mainObject__.promptMsg or "Unexpected prompt") end
dofile("HeadlessWrapper.lua")
io.read = read
assert(build, "PoB did not initialize")
dofile("API/Server.lua")
