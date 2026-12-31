-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Additional terms under section 7: see NOTICE
-- Places in an EPUB. Maqros keeps them as EPUB CFI (numbers of nodes in the file), KOReader as xpointers (names of nodes
-- in its own tree), which do not always agree about spaces. So a place here is a section and a number of letters
-- before it, where spaces are not letters. It is counted in the file itself, KOReader is not needed for it.

local Epub = {}
Epub.__index = Epub

local CHAR = "[%z\1-\127\194-\244][\128-\191]*"
-- no-break space, soft hyphen, zero width ones
local EMPTY = { [" "] = true, ["\t"] = true, ["\n"] = true, ["\r"] = true, ["\f"] = true, ["\194\160"] = true, ["\194\173"] = true,
    ["\226\128\139"] = true, ["\226\128\140"] = true, ["\226\128\141"] = true, ["\239\187\191"] = true }
local VOID = { area = true, base = true, br = true, col = true, embed = true, hr = true, img = true, input = true, link = true, meta = true, source = true, wbr = true }
local NAMED = { amp = 38, lt = 60, gt = 62, quot = 34, apos = 39, nbsp = 160, shy = 173, laquo = 171, raquo = 187, ndash = 8211, mdash = 8212,
    lsquo = 8216, rsquo = 8217, sbquo = 8218, ldquo = 8220, rdquo = 8221, bdquo = 8222, bull = 8226, hellip = 8230, copy = 169, middot = 183,
    deg = 176, times = 215, eacute = 233, egrave = 232, agrave = 224, ccedil = 231, uuml = 252, ouml = 246, auml = 228, szlig = 223 }

local function utf8(code)
    if code < 0x80 then return string.char(code) end
    if code < 0x800 then return string.char(0xC0 + math.floor(code / 0x40), 0x80 + code % 0x40) end
    if code < 0x10000 then
        return string.char(0xE0 + math.floor(code / 0x1000), 0x80 + math.floor(code / 0x40) % 0x40, 0x80 + code % 0x40)
    end
    return string.char(0xF0 + math.floor(code / 0x40000), 0x80 + math.floor(code / 0x1000) % 0x40, 0x80 + math.floor(code / 0x40) % 0x40, 0x80 + code % 0x40)
end

local function decode(text)
    if not text:find("&", 1, true) then return text end
    return (text:gsub("&(#?)(%w+);", function(number, name)
        local code = NAMED[name]
        if number ~= "" then
            code = name:match("^[xX]") and tonumber(name:sub(2), 16) or tonumber(name)
        end
        return code and code > 0 and code < 0x110000 and utf8(code) or nil
    end))
end

local function squeeze(text)
    return (text:gsub("[%s\194\226\239][\128-\191]*", function(char) return EMPTY[char] and "" or nil end))
end
Epub.squeeze = squeeze

-- walks over the letters of a text until stop(letters, units, shown) says true
-- letters = bytes without spaces, units = as JavaScript counts, shown = characters with every row of spaces as one,
-- all = characters
local function walk(text, stop)
    local letters, units, shown, all, space = 0, 0, 0, 0, false
    for char in text:gmatch(CHAR) do
        local empty = EMPTY[char]
        if stop(letters, units, shown, all, empty) then break end
        local is_space = #char == 1 and empty
        if not (is_space and space) then shown = shown + 1 end
        space = is_space
        if not empty then letters = letters + #char end
        units = units + (#char == 4 and 2 or 1)
        all = all + 1
    end
    return letters, units, shown, all
end

-- the tree of one file, as a browser builds it from XHTML
local function parse(html)
    local top = { kids = {} }
    local node, at = top, 1
    local function add(text)
        if text == "" then return end
        local last = node.kids[#node.kids]
        if last and last.text then last.text = last.text .. text
        else table.insert(node.kids, { text = text, up = node }) end
    end
    while true do
        local open = html:find("<", at, true)
        add(decode(html:sub(at, (open or 0) - 1)))
        if not open then break end
        local close
        if html:sub(open, open + 3) == "<!--" then
            close = select(2, html:find("-->", open + 4, true))
        elseif html:sub(open, open + 8) == "<![CDATA[" then
            local from, to = html:find("]]>", open + 9, true)
            add(html:sub(open + 9, (from or 0) - 1))
            close = to
        elseif html:find("^<[!?]", open) then
            close = html:find(">", open, true)
            local inner = html:find("[", open, true) -- <!DOCTYPE html [ ... ]>
            if inner and close and inner < close then close = select(2, html:find("]%s*>", inner)) end
        else
            local slash, name = html:match("^<(/?)([%w:_-]+)", open)
            if name then
                name = name:lower():gsub("^.*:", "")
                -- a value in quotes can have > inside
                close = open
                repeat
                    close = html:find("[>\"']", close + 1)
                    local quote = close and html:sub(close, close)
                    if quote and quote ~= ">" then close = html:find(quote, close + 1, true) end
                until not close or quote == ">"
                if slash == "/" then
                    local up = node
                    while up.up and up.name ~= name do up = up.up end
                    if up.up then node = up.up end
                elseif close then
                    local new = { name = name, kids = {}, up = node, tag = html:sub(open, close) }
                    table.insert(node.kids, new)
                    if html:sub(close - 1, close - 1) ~= "/" and not VOID[name] then
                        if name == "script" or name == "style" then
                            local stop = html:lower():find("</" .. name, close, true)
                            close = stop and html:find(">", stop, true)
                        else
                            node = new
                        end
                    end
                end
            else
                add("<")
                close = open
            end
        end
        if not close then break end
        at = close + 1
    end
    return top
end

local function find(node, name)
    for _, kid in ipairs(node.kids or {}) do
        if kid.name == name then return kid end
        local found = find(kid, name)
        if found then return found end
    end
end

local function attribute(node, name)
    local value = node.tag:match("[%s]" .. name .. "%s*=%s*\"([^\"]*)\"") or node.tag:match("[%s]" .. name .. "%s*=%s*'([^']*)'")
    return value and decode(value)
end

-- its number in a CFI: elements are even, the text between them is odd
local function step(node)
    local count = 0
    for _, kid in ipairs(node.up.kids) do
        if kid == node then break end
        if kid.name then count = count + 1 end
    end
    return node.name and count * 2 + 2 or count * 2 + 1
end

local function steps(node, root)
    local path = {}
    while node ~= root do
        table.insert(path, 1, step(node))
        node = node.up
    end
    return path
end

-- read(path) = the text of a file inside the book
function Epub.new(read)
    local container = parse(read("META-INF/container.xml") or "")
    local rootfile = find(container, "rootfile")
    local path = rootfile and attribute(rootfile, "full%-path")
    local package = path and find(parse(read(path) or ""), "package")
    local manifest, spine = package and find(package, "manifest"), package and find(package, "spine")
    if not (manifest and spine) then return end
    local files = {}
    for _, item in ipairs(manifest.kids) do
        if item.name == "item" then files[attribute(item, "id") or ""] = attribute(item, "href") end
    end
    local self = setmetatable({ read = read, trees = {}, files = {}, bases = {} }, Epub)
    local dir = path:match("^(.*/)") or ""
    for _, item in ipairs(spine.kids) do
        if item.name == "itemref" then
            local href = (files[attribute(item, "idref") or ""] or ""):gsub("#.*", "")
            href = (dir .. href):gsub("%%(%x%x)", function(hex) return string.char(tonumber(hex, 16)) end)
            repeat
                local count
                href, count = href:gsub("[^/]+/%.%./", "", 1)
            until count == 0
            table.insert(self.files, (href:gsub("^%./", "")))
            table.insert(self.bases, "/" .. table.concat(steps(item, package), "/"))
        end
    end
    return self
end

-- the letters of a section, and where every text begins in them
function Epub:section(index)
    if self.trees[index] ~= nil then return self.trees[index] or nil end
    local file = self.files[index]
    local root = file and find(parse(self.read(file) or ""), "html")
    local body = root and find(root, "body")
    if not body then
        self.trees[index] = false
        return
    end
    local section = { root = root, body = body, texts = {} }
    local parts, length = {}, 0
    local function visit(node)
        node.start = length
        if node.text then
            local letters = squeeze(node.text)
            table.insert(parts, letters)
            length = length + #letters
            if letters ~= "" then table.insert(section.texts, node) end
        else
            for _, kid in ipairs(node.kids) do visit(kid) end
        end
    end
    visit(body)
    section.letters = table.concat(parts)
    self.trees[index] = section
    return section
end

-- the text where this letter is, and how far inside. after = the place behind the letter before it
local function text_at(section, at, after)
    local low, high = 1, #section.texts
    while low < high do
        local middle = math.ceil((low + high) / 2)
        local start = section.texts[middle].start
        if start < at or (start == at and not after) then low = middle else high = middle - 1 end
    end
    local node = section.texts[low]
    if not node then return end
    local inside = at - node.start
    local _, units, shown, all = walk(node.text, function(letters, _, _, _, empty) return letters >= inside and (after or not empty) end)
    return node, units, shown, all
end

function Epub:to_cfi(index, from, to)
    local section = self:section(index)
    local node, units = nil, nil
    if section then node, units = text_at(section, from) end
    if not node then return self.bases[index] and "epubcfi(" .. self.bases[index] .. "!/4)" end
    local first = steps(node, section.root)
    if not to then return ("epubcfi(%s!/%s:%d)"):format(self.bases[index], table.concat(first, "/"), units) end
    local last_node, last_units = text_at(section, to, true)
    local last = steps(last_node, section.root)
    local same = 0
    while same < #first - 1 and same < #last - 1 and first[same + 1] == last[same + 1] do same = same + 1 end
    local shared = same > 0 and "/" .. table.concat(first, "/", 1, same) or ""
    return ("epubcfi(%s!%s,/%s:%d,/%s:%d)"):format(self.bases[index], shared,
        table.concat(first, "/", same + 1), units, table.concat(last, "/", same + 1), last_units)
end

-- the section and the letters before the place
function Epub:from_cfi(cfi)
    local inner = cfi:match("^epubcfi%((.*)%)$")
    if not inner then return end
    inner = inner:gsub("%^.", ""):gsub("%b[]", "")
    local parent, first, last = inner:match("^([^,]*),([^,]*),([^,]*)$")
    local base, path = ((parent or inner) .. (first or "")):match("^([^!]*)!?(.*)$")
    local index
    for i, known in ipairs(self.bases) do
        if known == base then index = i end
    end
    local section = index and self:section(index)
    if not section then return end
    local function letters(route)
        local node, offset = section.root, tonumber(route:match(":(%d+)")) or 0
        for number in route:gmatch("/(%d+)") do
            number = tonumber(number)
            local count, found = 0, nil
            for _, kid in ipairs(node.kids or {}) do
                if kid.name then count = count + 2 end
                if (kid.name and count == number) or (kid.text and count + 1 == number) then found = kid end
            end
            if not found then break end
            node = found
        end
        if not node.start then return 0 end
        if not node.text then return node.start end
        return node.start + (walk(node.text, function(_, units) return units >= offset end))
    end
    local from = letters(path)
    if not last then return index, from end
    return index, from, letters(parent:match("!(.*)$") .. last)
end

-- KOReader forgets the texts of only spaces between paragraphs, but not the ones inside of a paragraph
local function is_paragraph(node)
    for _, kid in ipairs(node.kids) do
        if kid.text and squeeze(kid.text) ~= "" then return true end
    end
end

-- and it changes no spaces in <pre>
local function is_pre(node)
    while node do
        if node.name == "pre" then return true end
        node = node.up
    end
end

-- about where an xpointer is: /body/DocFragment[3]/body/div/p[2]/text()[1].15
function Epub:from_xpointer(xpointer)
    local index, path = xpointer:match("^/body/DocFragment%[(%d+)%]/body(.*)$")
    if not index then
        index, path = 1, xpointer:match("^/body/DocFragment/body(.*)$")
    end
    index = tonumber(index)
    local section = path and self:section(index)
    if not section then return index, 0 end
    local offset = tonumber(path:match("%.(%d+)$")) or 0
    local node = section.body
    for name in path:gsub("%.%d+$", ""):gmatch("/([^/]+)") do
        local wanted = tonumber(name:match("%[(%d+)%]")) or 1
        name = name:gsub("%[%d+%]", "")
        local found
        local every = name == "text()" and is_paragraph(node)
        for _, kid in ipairs(node.kids or {}) do
            if kid.name == name or (name == "text()" and kid.text and (every or kid.text:find("%S"))) then
                wanted = wanted - 1
                if wanted == 0 then found = kid end
            end
        end
        if not found then break end
        node = found
    end
    if not node.text then return index, node.start end
    local pre = is_pre(node)
    return index, node.start + (walk(node.text, function(_, _, shown, all) return (pre and all or shown) >= offset end))
end

-- the xpointers this place can have in KOReader, the best one first
function Epub:to_xpointers(index, at, after)
    local section = self:section(index)
    if not section then return {} end
    local node, _, shown, all = text_at(section, at, after)
    if not node then return {} end
    -- first = from which text to count, false = only texts with letters
    local function path_of(one, first)
        local path = ""
        while one ~= section.body do
            local number, count = 0, 0
            for i, kid in ipairs(one.up.kids) do
                local same = one.name and kid.name == one.name
                if one.text and kid.text then
                    if first then same = i >= first else same = kid.text:find("%S") end
                end
                if same then
                    count = count + 1
                    if kid == one then number = count end
                end
            end
            path = "/" .. (one.name or "text()") .. (count > 1 and "[" .. number .. "]" or "") .. path
            one = one.up
        end
        return ("/body/DocFragment[%d]/body"):format(index) .. path
    end
    local offsets = { shown }
    -- spaces at the beginning of a paragraph are not there in KOReader
    if node.text:find("^%s") and shown > 0 then table.insert(offsets, 1, shown - 1) end
    if all ~= shown then table.insert(offsets, is_pre(node) and 1 or #offsets + 1, all) end
    local paths, found, known = { path_of(node, 1), path_of(node, 2), path_of(node) }, {}, {}
    for _, path in ipairs(paths) do
        for _, offset in ipairs(offsets) do
            local xpointer = path .. "." .. offset
            if not known[xpointer] then table.insert(found, xpointer) end
            known[xpointer] = true
        end
    end
    table.insert(found, path_of(node.up))
    return found
end

-- the quote nearest to this place, first in its own section, then in the ones around it
function Epub:find(quote, index, at)
    local letters = squeeze(quote)
    if letters == "" then return end
    for distance = 0, 3 do
        for _, one in ipairs(distance == 0 and { index } or { index - distance, index + distance }) do
            local section = self:section(one)
            local best
            local from = section and section.letters:find(letters, 1, true)
            while from do
                if not best or math.abs(from - 1 - at) < math.abs(best - at) then best = from - 1 end
                from = section.letters:find(letters, from + 1, true)
            end
            if best then return one, best, best + #letters end
        end
    end
end

return Epub
