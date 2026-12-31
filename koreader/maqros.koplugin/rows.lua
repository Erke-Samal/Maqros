-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Additional terms under section 7: see NOTICE
-- The files in `maqros-sync`. Every device writes only its own ones, a row in one line, and of two versions of a row
-- the newer one is right. The same rules are in core/src/sync.rs.

local bit = require("bit")
local json = require("dkjson")
local lfs = require("libs/libkoreader-lfs")
local sha2 = require("ffi/sha2")

local Rows = { DIR = "maqros-sync" }
Rows.__index = Rows

local HEAD = '{"maqros":1}'
local BOOK_IDS = "b2eef7c922524e4cb7960c7d62323637" -- the same in core/src/books.rs

local function uuid(hex, version)
    local variant = bit.bor(bit.band(tonumber(hex:sub(17, 17), 16), 3), 8)
    return ("%s-%s-%d%s-%x%s-%s"):format(hex:sub(1, 8), hex:sub(9, 12), version, hex:sub(14, 16), variant, hex:sub(18, 20), hex:sub(21, 32))
end

function Rows.random_id()
    local file = io.open("/dev/urandom", "rb")
    local bytes = file and file:read(16)
    if file then file:close() end
    bytes = bytes or sha2.hex_to_bin(sha2.md5(os.time() .. os.clock() .. tostring({}) .. math.random()))
    return uuid(sha2.bin_to_hex(bytes), 4)
end

-- the same text always gets the same id
function Rows.id_of(text)
    return uuid(sha2.md5(text), 3)
end

function Rows.book_id(path)
    local file = io.open(path, "rb")
    if not file then return end
    local hash = sha2.sha256()
    for part in function() return file:read(2 ^ 18) end do hash(part) end
    file:close()
    return uuid(sha2.sha1(sha2.hex_to_bin(BOOK_IDS .. hash())), 5)
end

function Rows.now()
    return os.time() * 1000
end

-- the nearest folder above the book that Maqros uses
function Rows.folder(path)
    local dir = path:match("^(.*)/[^/]*$")
    while dir do
        if lfs.attributes(dir .. "/" .. Rows.DIR, "mode") == "directory" then return dir end
        dir = dir:match("^(.*)/[^/]*$")
    end
end

-- nil and the reason when the files cannot be used
function Rows.open(folder, device)
    local self = setmetatable({ dir = folder .. "/" .. Rows.DIR, device = device, files = {} }, Rows)
    for name in lfs.dir(self.dir) do
        -- a cloud can add words about a conflict after the name of the table
        local owner, rest = name:match("^(%x%x%x%x%x%x%x%x%-%x%x%x%x%-%x%x%x%x%-%x%x%x%x%-%x%x%x%x%x%x%x%x%x%x%x%x)%.(.*)%.jsonl$")
        if owner then
            local file = io.open(self.dir .. "/" .. name, "rb")
            local head = file and file:read(64) or ""
            if file then file:close() end
            local version = tonumber(head:match('^{"maqros":(%d+)}'))
            if version and version > 1 then return nil, "newer" end
            if version then
                table.insert(self.files, { name = name, owner = owner, table = rest:match("^[%a_]*") })
            elseif head ~= "" and head:sub(1, 1) ~= "{" then
                return nil, "locked"
            end
        end
    end
    return self
end

-- rows of a table that have this text in them, from all devices or only from one
function Rows:each(name, text, owner)
    local found = {}
    for _, one in ipairs(self.files) do
        if one.table == name and (not owner or one.owner == owner) then
            local file = io.open(self.dir .. "/" .. one.name, "rb")
            if file then
                for line in file:lines() do
                    if line ~= HEAD and (not text or line:find(text, 1, true)) then
                        local row = json.decode(line)
                        if type(row) == "table" then table.insert(found, row) end
                    end
                end
                file:close()
            end
        end
    end
    return found
end

-- the newest version of every row by its id
function Rows:newest(name, text)
    local rows = {}
    for _, row in ipairs(self:each(name, text)) do
        local old = row.id and rows[row.id]
        if row.id and row.updated_at and (not old or old.updated_at < row.updated_at) then rows[row.id] = row end
    end
    return rows
end

-- adds rows to the own file of this device, key(row) = what must be there only once
function Rows:write(name, rows, key)
    if #rows == 0 then return true end
    local all, places = {}, {}
    for _, list in ipairs({ self:each(name, nil, self.device), rows }) do
        for _, row in ipairs(list) do
            local place = places[key(row)] or #all + 1
            places[key(row)] = place
            all[place] = row
        end
    end
    local lines = { HEAD }
    for _, row in ipairs(all) do table.insert(lines, (json.encode(row))) end
    local path = self.dir .. "/" .. self.device .. "." .. name .. ".jsonl"
    local file = io.open(path .. ".tmp", "wb")
    if not file then return false end
    local ok = file:write(table.concat(lines, "\n"), "\n")
    ok = file:close() and ok and os.rename(path .. ".tmp", path)
    if not ok then os.remove(path .. ".tmp") end
    return ok and true or false
end

return Rows
