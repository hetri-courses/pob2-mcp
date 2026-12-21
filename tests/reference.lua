package.path = "./?.lua;../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path
dofile("HeadlessWrapper.lua")
newBuild()
loadBuildFromXML(io.read("*a"),"Reference")
build.calcsTab:BuildOutput()
local out = build.calcsTab.mainOutput
print("REF " .. require("dkjson").encode({Life=out.Life,Armour=out.Armour,TotalDPS=out.TotalDPS,BlockChance=out.BlockChance}))
