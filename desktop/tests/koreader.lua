-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Additional terms under section 7: see NOTICE
-- A patch for KOReader, only for koreader.mjs: when a book is open, it does what MAQROS_DO says, writes the answer
-- to MAQROS_ANSWER and closes the program.

-- it is there two times: before KOReader looks at the device and when everything is ready
if not MAQROS_TEST then
    MAQROS_TEST = true
    local lfs = require("libs/libkoreader-lfs")
    local attributes = lfs.attributes
    lfs.attributes = function(path, ...) -- a computer with hwdetect is taken for a Kobo
        if path ~= "/usr/bin/hwdetect" then return attributes(path, ...) end
    end
    return
end

local json = require("dkjson")

local TOOLS = [[
    local ui, UIManager = ...
    local document, annotations = ui.document, ui.annotation.annotations
    local function mark(quote, color, note)
        local found
        if ui.rolling then
            local hit = document:findAllText(quote, false, 0, 1, false)[1]
            found = { text = quote, pos0 = hit.start, pos1 = hit["end"] }
        else
            local page = ui.paging.current_page
            for _, line in ipairs(document:getPageTextBoxes(page)) do
                for _, word in ipairs(line) do
                    if word.word == quote then
                        local pos = { x = (word.x0 + word.x1) / 2, y = (word.y0 + word.y1) / 2, page = page, zoom = 1, rotation = 0 }
                        found = found or { text = quote, pos0 = pos, pos1 = pos, pboxes = document:getPageBoxesFromPositions(page, pos, pos) }
                    end
                end
            end
        end
        found.color, found.note = color, note
        ui.highlight.selected_text = found
        ui.highlight:saveHighlight()
    end
    local function find(text)
        for i, item in ipairs(annotations) do if item.text == text then return item, i end end
    end
]]

local function answer(value)
    local file = io.open(os.getenv("MAQROS_ANSWER"), "w")
    file:write((json.encode(value)))
    file:close()
end

local function start()
    local UIManager = require("ui/uimanager")
    UIManager:scheduleIn(2, function()
        local ui = require("apps/reader/readerui").instance
        local ok, value = pcall(function() return assert(loadstring(TOOLS .. os.getenv("MAQROS_DO")))(ui, UIManager) end)
        local list = {}
        for _, item in ipairs(ui.annotation.annotations) do
            local text = item.pos1 and ui.rolling and ui.document:getTextFromXPointers(item.pos0, item.pos1)
            table.insert(list, {
                text = item.text, note = item.note, color = item.color, drawer = item.drawer, maqros = item.maqros, there = text or nil,
                page = item.page, boxes = item.pboxes and #item.pboxes,
            })
        end
        answer({ value = value, failed = not ok, list = list })
        ui:onClose()
        UIManager:quit()
    end)
end

local ReaderUI = require("apps/reader/readerui")
local show = ReaderUI.showReader
function ReaderUI:showReader(...)
    show(self, ...)
    start()
end
