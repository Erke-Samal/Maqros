-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Additional terms under section 7: see NOTICE
-- the language of KOReader, English when there is no translation

local TEXTS = {
    ["Shares the reading place, highlights, bookmarks and words with Maqros through the folder of books."] = {
        ru = "Передаёт место чтения, выделения, закладки и слова в Maqros и обратно через папку с книгами.",
        kk = "Оқу орнын, белгілеулерді, бетбелгілерді және сөздерді кітап қалтасы арқылы Maqros-пен бөліседі.",
    },
    ["Sync this book now"] = { ru = "Синхронизировать эту книгу", kk = "Осы кітапты қазір синхрондау" },
    ["When a book is opened and closed"] = { ru = "При открытии и закрытии книги", kk = "Кітап ашылғанда және жабылғанда" },
    ["There is no folder “maqros-sync” next to this book or above it. Turn on the sync in Maqros and open the book from its folder."] = {
        ru = "Рядом с книгой и выше неё нет папки «maqros-sync». Включите синхронизацию в Maqros и откройте книгу из его папки.",
        kk = "Кітаптың жанында да, одан жоғары да «maqros-sync» қалтасы жоқ. Maqros ішінде синхрондауды қосып, кітапты соның қалтасынан ашыңыз.",
    },
    ["The files of Maqros are under a password, KOReader cannot read them. Nothing was changed."] = {
        ru = "Файлы Maqros под паролем, KOReader не может их прочитать. Ничего не изменено.",
        kk = "Maqros файлдары құпиясөзбен қорғалған, KOReader оларды оқи алмайды. Ештеңе өзгерген жоқ.",
    },
    ["Maqros on another device is newer, update this plugin. Nothing was changed."] = {
        ru = "На другом устройстве Maqros новее, обновите этот плагин. Ничего не изменено.",
        kk = "Басқа құрылғыдағы Maqros жаңарақ, осы плагинді жаңартыңыз. Ештеңе өзгерген жоқ.",
    },
    ["Could not write to the folder of Maqros."] = { ru = "Не удалось записать в папку Maqros.", kk = "Maqros қалтасына жазу мүмкін болмады." },
    ["Places in this format are not the same in KOReader and Maqros. Only words are shared."] = {
        ru = "В этом формате места в KOReader и Maqros не совпадают. Передаются только слова.",
        kk = "Бұл пішімде KOReader мен Maqros орындары сәйкес келмейді. Тек сөздер беріледі.",
    },
    ["Done. New here: %1, sent: %2."] = { ru = "Готово. Новое здесь: %1, отправлено: %2.", kk = "Дайын. Мұндағы жаңасы: %1, жіберілгені: %2." },
    ["On another device you stopped at %1%. Go there?"] = {
        ru = "На другом устройстве вы остановились на %1%. Перейти туда?",
        kk = "Басқа құрылғыда %1%-да тоқтадыңыз. Сонда өту керек пе?",
    },
    ["Go"] = { ru = "Перейти", kk = "Өту" },
}

return function(text)
    local language = (G_reader_settings:readSetting("language") or "en"):sub(1, 2)
    return TEXTS[text] and TEXTS[text][language] or text
end
