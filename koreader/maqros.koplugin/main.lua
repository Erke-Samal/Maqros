-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Additional terms under section 7: see NOTICE
-- KOReader as one more device of Maqros: it reads and writes the same files in `maqros-sync`.

local ConfirmBox = require("ui/widget/confirmbox")
local Event = require("ui/event")
local InfoMessage = require("ui/widget/infomessage")
local UIManager = require("ui/uimanager")
local WidgetContainer = require("ui/widget/container/widgetcontainer")
local lfs = require("libs/libkoreader-lfs")
local logger = require("logger")
local template = require("ffi/util").template
local realpath = require("ffi/util").realpath
local Epub = require("epub")
local Rows = require("rows")
local t = require("texts")

-- Maqros has four colors
local TO_MAQROS = { yellow = "yellow", orange = "yellow", gray = "yellow", green = "green", olive = "green", blue = "blue", cyan = "blue", red = "pink", purple = "pink" }
local FROM_MAQROS = { yellow = "yellow", green = "green", blue = "blue", pink = "purple" }
local REASONS = {
    folder = "There is no folder “maqros-sync” next to this book or above it. Turn on the sync in Maqros and open the book from its folder.",
    locked = "The files of Maqros are under a password, KOReader cannot read them. Nothing was changed.",
    newer = "Maqros on another device is newer, update this plugin. Nothing was changed.",
    write = "Could not write to the folder of Maqros.",
}

local Maqros = WidgetContainer:extend{
    name = "maqros",
    is_doc_only = true,
}

function Maqros:init()
    self.ui.menu:registerToMainMenu(self)
end

function Maqros:addToMainMenu(menu_items)
    menu_items.maqros = {
        text = "Maqros",
        sorting_hint = "more_tools",
        sub_item_table = {
            { text = t("Sync this book now"), callback = function() self:sync(true, true) end },
            {
                text = t("When a book is opened and closed"),
                checked_func = function() return G_reader_settings:nilOrTrue("maqros_auto") end,
                callback = function() G_reader_settings:flipNilOrTrue("maqros_auto") end,
            },
        },
    }
end

function Maqros:onReaderReady()
    if G_reader_settings:nilOrTrue("maqros_auto") then
        UIManager:nextTick(function()
            if self.ui.document then self:sync(false, true) end
        end)
    end
end

function Maqros:onCloseDocument()
    if G_reader_settings:nilOrTrue("maqros_auto") then self:sync(false, false) end
end

function Maqros:onSuspend()
    if G_reader_settings:nilOrTrue("maqros_auto") then self:sync(false, false) end
end

-- tell = answer in a window, ask = the reader can be asked about the place of another device
function Maqros:sync(tell, ask)
    local ok, done, reason = pcall(self.exchange, self, ask)
    if not ok then logger.warn("Maqros:", done) end
    if not tell then return end
    local text
    if not ok then text = tostring(done)
    elseif not done then text = t(REASONS[reason])
    else
        text = template(t("Done. New here: %1, sent: %2."), done.came, done.sent)
        if done.no_places then text = text .. "\n\n" .. t("Places in this format are not the same in KOReader and Maqros. Only words are shared.") end
    end
    UIManager:show(InfoMessage:new{ text = text })
end

function Maqros:exchange(ask)
    local path = realpath(self.ui.document.file) or self.ui.document.file
    local folder = Rows.folder(path)
    if not folder then return nil, "folder" end
    local device = G_reader_settings:readSetting("maqros_device")
    if not device then
        device = Rows.random_id()
        G_reader_settings:saveSetting("maqros_device", device)
        G_reader_settings:flush()
    end
    local rows, reason = Rows.open(folder, device)
    if not rows then return nil, reason end
    local book = self:bookId(path)
    if not book then return nil, "folder" end

    local done = { came = 0, sent = 0 }
    local ok = self:words(rows, book, done)
    if self.ui.paging then
        ok = self:notes(rows, book, done) and self:place(rows, book, ask) and ok
    elseif self:epub() then
        ok = self:notes(rows, book, done) and self:place(rows, book, ask) and ok
    else
        done.no_places = true
    end
    if not ok then return nil, "write" end
    return done
end

-- counting a big book again takes time on a small device, so its number is remembered
function Maqros:bookId(path)
    local info = lfs.attributes(path)
    local known = self.ui.doc_settings:readSetting("maqros_book")
    if info and not (known and known.size == info.size and known.time == info.modification) then
        known = { id = Rows.book_id(path), size = info.size, time = info.modification }
        self.ui.doc_settings:saveSetting("maqros_book", known)
    end
    return known and known.id
end

function Maqros:epub()
    if self.epub_places == nil then
        local document = self.ui.document
        self.epub_places = document.file:lower():match("%.epub$") and Epub.new(function(path) return document:getDocumentFileContent(path) end) or false
    end
    return self.epub_places
end

-- places

-- the place of a note or of the page as Maqros writes it
function Maqros:position(from, to, quote)
    if self.ui.paging then return ("epubcfi(/6/%d)"):format(from * 2) end
    local epub = self:epub()
    local index, start = epub:from_xpointer(from)
    if not index then return end
    if not to then return epub:to_cfi(index, start) end
    local found, first, last = epub:find(quote, index, start)
    if found then return epub:to_cfi(found, first, last) end
    -- the text of the quote was changed, or it goes over the end of a file
    local other, stop = epub:from_xpointer(to)
    local section = epub:section(index)
    if not section then return end
    return epub:to_cfi(index, start, other == index and stop > start and stop or #section.letters)
end

-- where to go in this document, nil = there is no such place
function Maqros:target(position)
    if self.ui.paging then
        local page = tonumber(position:match("^epubcfi%(/6/(%d+)"))
        page = page and page / 2
        return page and page >= 1 and page <= self.ui.document:getPageCount() and page or nil
    end
    local epub = self:epub()
    local index, start = epub:from_cfi(position)
    for _, xpointer in ipairs(index and epub:to_xpointers(index, start) or {}) do
        if self.ui.document:isXPointerInDocument(xpointer) then return xpointer end
    end
end

-- a highlight of another device as KOReader keeps it: page, pos0, pos1, pboxes
function Maqros:marked(row)
    local document = self.ui.document
    if self.ui.paging then
        local page = self:target(row.position)
        local lines = page and document.getPageTextBoxes and document:getPageTextBoxes(page)
        if not lines then return end
        local quote, parts, words, length = Epub.squeeze(row.quote), {}, {}, 0
        for _, line in ipairs(lines) do
            for _, word in ipairs(line) do
                local letters = Epub.squeeze(word.word or "")
                table.insert(words, { at = length, box = word })
                table.insert(parts, letters)
                length = length + #letters
            end
        end
        local from, to = table.concat(parts):find(quote, 1, true)
        if not from or quote == "" then return end
        local first, last
        for _, word in ipairs(words) do
            if word.at < from then first = word.box end
            if word.at < to then last = word.box end
        end
        local function middle(box)
            return { x = (box.x0 + box.x1) / 2, y = (box.y0 + box.y1) / 2, page = page, zoom = 1, rotation = 0 }
        end
        local pos0, pos1 = middle(first), middle(last)
        local boxes = document:getPageBoxesFromPositions(page, pos0, pos1)
        return boxes and { page = page, pos0 = pos0, pos1 = pos1, pboxes = boxes }
    end
    local epub = self:epub()
    local index, start = epub:from_cfi(row.position)
    if not index then return end
    local found, first, last = epub:find(row.quote, index, start)
    if not found then return end
    local letters = Epub.squeeze(row.quote)
    local ends = epub:to_xpointers(found, last, true)
    for _, pos0 in ipairs(epub:to_xpointers(found, first)) do
        if document:isXPointerInDocument(pos0) then
            for _, pos1 in ipairs(ends) do
                local text = document:isXPointerInDocument(pos1) and document:getTextFromXPointers(pos0, pos1)
                if text and Epub.squeeze(text) == letters then return { page = pos0, pos0 = pos0, pos1 = pos1 } end
            end
        end
    end
end

-- highlights and bookmarks

local function milliseconds(datetime)
    local year, month, day, hour, min, sec = (datetime or ""):match("(%d+)-(%d+)-(%d+) (%d+):(%d+):(%d+)")
    return year and os.time({ year = year, month = month, day = day, hour = hour, min = min, sec = sec }) * 1000 or Rows.now()
end

local function text_of(item)
    local text = item.note and item.note:match("^%s*(.-)%s*$")
    return text ~= "" and text or nil
end

function Maqros:notes(rows, book, done)
    local annotations = self.ui.annotation.annotations
    local seen = self.ui.doc_settings:readSetting("maqros_notes") or {} -- what both sides agreed on the last time
    local all, changed, here = rows:newest("notes", book), {}, {}
    local now = Rows.now()

    local function change(row, values)
        local new = {}
        for name, value in pairs(row) do new[name] = value end
        for _, name in ipairs({ "text", "color", "deleted_at" }) do
            if values[name] ~= nil then new[name] = values[name] or nil end
        end
        new.updated_at = math.max(now, row.updated_at + 1)
        all[row.id] = new
        table.insert(changed, new)
    end

    for i = #annotations, 1, -1 do
        local item = annotations[i]
        local text, color = text_of(item), TO_MAQROS[item.color or "yellow"] or "yellow"
        local row, old = all[item.maqros], seen[item.maqros]
        if not item.maqros then
            local position = self:position(item.page, item.drawer and item.pos1, item.text or "")
            if position and (not item.drawer or (item.text or "") ~= "") then
                item.maqros = Rows.random_id()
                row = {
                    id = item.maqros, book_id = book, kind = item.drawer and "highlight" or "bookmark", position = position,
                    page = self.ui.paging and item.page or nil, chapter = item.chapter ~= "" and item.chapter or nil,
                    quote = item.drawer and item.text or nil, text = text, color = color, anki_guid = "maqros-" .. item.maqros,
                    created_at = milliseconds(item.datetime), updated_at = now,
                }
                all[row.id] = row
                table.insert(changed, row)
            end
        elseif row and row.deleted_at then
            self.ui.bookmark:removeItemByIndex(i)
            done.came = done.came + 1
        elseif row and old and (old.text ~= text or old.color ~= color) then
            change(row, { text = text or false, color = color })
        elseif row and (row.text ~= text or row.color ~= color) then
            item.note = row.text
            if row.color ~= color then item.color = FROM_MAQROS[row.color] end
            done.came = done.came + 1
        end
        if item.maqros then here[item.maqros] = true end
    end

    for id, row in pairs(all) do
        if row.book_id == book and not row.deleted_at and not here[id] then
            if seen[id] then -- it was deleted in KOReader
                change(row, { deleted_at = now })
            else
                local item
                if row.kind == "bookmark" and row.position then
                    local target = self:target(row.position)
                    item = target and { page = target }
                elseif row.kind == "highlight" and row.position and (row.quote or "") ~= "" then
                    item = self:marked(row)
                    if item then
                        item.drawer, item.color, item.text = self.ui.view.highlight.saved_drawer, FROM_MAQROS[row.color], row.quote
                    end
                end
                if item then
                    item.maqros, item.note, item.chapter = id, row.text, row.chapter
                    item.datetime = os.date("%Y-%m-%d %H:%M:%S", math.floor(row.created_at / 1000))
                    self.ui.annotation:addItem(item)
                    here[id] = true
                    done.came = done.came + 1
                end
            end
        end
    end

    -- what could not be written is new the next time too
    if not rows:write("notes", changed, function(row) return row.id end) then return false end
    done.sent = done.sent + #changed
    local agreed = {}
    for id in pairs(here) do
        local row = all[id]
        if row and not row.deleted_at then agreed[id] = { text = row.text, color = row.color } end
    end
    self.ui.doc_settings:saveSetting("maqros_notes", agreed)
    self.ui.doc_settings:saveSetting("annotations", annotations)
    self.ui.doc_settings:flush()
    if done.came > 0 then UIManager:setDirty(self.ui.dialog, "ui") end
    return true
end

-- the reading place

function Maqros:place(rows, book, ask)
    local own, other
    for _, row in ipairs(rows:each("reading_state", book)) do
        if row.book_id == book and row.updated_at then
            if row.device_id == rows.device then
                if not own or own.updated_at < row.updated_at then own = row end
            elseif not other or other.updated_at < row.updated_at then
                other = row
            end
        end
    end
    local here = self.ui.paging and self.ui:getCurrentPage() or self.ui.document:getXPointer()
    local position = here and self:position(here)
    if not position then return true end
    self.opened = self.opened or position

    if ask and other and (not own or own.updated_at < other.updated_at) and other.position ~= position then
        local target = self:target(other.position)
        local is_here = target == here or (not self.ui.paging and target and self.ui.document:isXPointerInCurrentPage(target))
        if target and not is_here then
            UIManager:show(ConfirmBox:new{
                text = template(t("On another device you stopped at %1%. Go there?"), math.floor(other.progress * 100 + 0.5)),
                ok_text = t("Go"),
                ok_callback = function()
                    if self.ui.link then self.ui.link:addCurrentLocationToStack() end -- "Back" returns here
                    self.ui:handleEvent(self.ui.paging and Event:new("GotoPage", target) or Event:new("GotoXPointer", target, target))
                end,
            })
        end
        return true -- the place of this device is written when the book closes
    end
    -- opening a book is not reading, and the place must not look newer because of it
    if ask or position == self.opened or (own and own.position == position) then return true end
    local module = self.ui.paging or self.ui.rolling
    local row = {
        book_id = book, device_id = rows.device, position = position,
        progress = math.max(0, math.min(1, module:getLastPercent() or 0)), opened_at = Rows.now(), updated_at = Rows.now(),
    }
    return rows:write("reading_state", { row }, function(one) return one.book_id end)
end

-- words from the vocabulary builder, only from KOReader to Maqros

function Maqros:words(rows, book, done)
    local path = require("datastorage"):getSettingsDir() .. "/vocabulary_builder.sqlite3"
    if lfs.attributes(path, "mode") ~= "file" then return true end
    local props = self.ui.doc_props or {}
    local lower = require("ffi/utf8proc").lowercase_dumb
    local lang = (props.language or ""):lower():match("^%l%l%l?%f[%A]") or ""

    local db = require("lua-ljsqlite3/init").open(path, "ro")
    local ok, found = pcall(function()
        local statement = db:prepare([[SELECT v.word, v.create_time, v.prev_context, v.highlight, v.next_context
            FROM vocabulary v JOIN title t ON t.id = v.title_id WHERE t.name = ?]])
        local list = {}
        statement:bind(props.display_title or props.title or "")
        for row in function() return statement:step() end do
            table.insert(list, { word = row[1], time = tonumber(row[2]) * 1000, before = row[3], shown = row[4], after = row[5] })
        end
        statement:close()
        return list
    end)
    db:close()
    if not ok then
        logger.warn("Maqros: words", found)
        return true
    end
    if #found == 0 then return true end

    local known = {}
    for _, row in pairs(rows:newest("words")) do
        local key = (row.lang or "") .. "\n" .. (row.word_key or "")
        known[key] = math.max(known[key] or 0, row.deleted_at or math.huge) -- a deleted word comes back only if it was saved again
    end
    local new = {}
    for _, one in ipairs(found) do
        local word = one.word:match("^%s*(.-)%s*$")
        local key = lower(word)
        if word ~= "" and #word <= 100 and (known[lang .. "\n" .. key] or 0) < one.time then
            local id = Rows.id_of(lang .. "\n" .. key)
            local sentence = (one.before or "") .. (one.shown or word) .. (one.after or "")
            table.insert(new, {
                id = id, book_id = book, word = word, word_key = key, lang = lang, sentence = one.before and sentence:match("^%s*(.-)%s*$") or nil,
                anki_guid = "maqros-" .. id, created_at = one.time, updated_at = Rows.now(),
            })
        end
    end
    if not rows:write("words", new, function(row) return row.id end) then return false end
    done.sent = done.sent + #new
    return true
end

return Maqros
