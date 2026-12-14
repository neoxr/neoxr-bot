const OFFICIAL = [
   ['Blue', '🔵', 'Default-Blue@Minimal'],
   ['Blue Tonal', '🩵', 'Default-Blue@Tonal@Minimal'],
   ['Green', '🟢', 'Emerald@Minimal'],
   ['Emerald Tonal', '💚', 'Emerald@Tonal@Minimal'],
   ['Pink', '🩷', 'Pink@Minimal'],
   ['Red', '🔴', 'Red@Minimal'],
   ['Royal Blue', '🔷', 'Royal-Blue@Minimal'],
   ['Purple', '🟣', 'Tyrian-Purple@Minimal'],
   ['WhatsApp Green', '🟩', 'WhatsApp-Green@Minimal']
].map(([label, emoji, color]) => ({ label, emoji, color }))

const GROUPS = [
   ['GREEN & TEAL SHADES', [['WhatsApp Green', '🟩', 'WhatsApp-Green'], ['Charcoal Green', '🌲', 'Charcoal-Green'], ['Emerald', '💚', 'Emerald'], ['Lime', '🍏', 'Lime'], ['Merino Teal', '🦚', 'Merino-Teal']]],
   ['BLUE SHADES', [['Default Blue', '🔵', 'Default-Blue'], ['Sky Blue', '🩵', 'Sky-Blue'], ['Royal Blue', '🔷', 'Royal-Blue'], ['Dark Cerulean', '🌊', 'Dark-Cerulean']]],
   ['PURPLE SHADES', [['Pearl Indigo', '🪻', 'Pearl-Indigo'], ['Tyrian Purple', '🟣', 'Tyrian-Purple'], ['Persian Plum', '🍇', 'Persian-Plum']]],
   ['RED & PINK SHADES', [['Red', '🔴', 'Red'], ['Pink', '🩷', 'Pink']]],
   ['ORANGE & YELLOW SHADES', [['Sunset Orange', '🌅', 'Sunset-Orange'], ['Sunrise Orange', '🌇', 'Sunrise-Orange'], ['Lemon', '🍋', 'Lemon'], ['Warm Yellow', '💛', 'Warm-Yellow']]],
   ['NEUTRAL & EARTH SHADES', [['Default', '⚪', 'Default'], ['Default Mono', '⚫', 'Default-Mono'], ['Dune Mono', '🏜️', 'Dune-Mono'], ['Brown', '🤎', 'Brown'], ['Cream', '🤍', 'Cream']]]
].map(([title, colors]) => ({ title, colors: colors.map(([label, emoji, color]) => ({ label, emoji, color })) }))

const BASE = GROUPS.flatMap(g => g.colors)
const BUBBLES = [
   ...BASE,
   ...BASE.filter(c => c.color !== 'Default').map(c => ({ ...c, label: `${c.label} Tonal`, color: `${c.color}@Tonal` }))
]

const norm = v => String(v ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ')

const find = (input, official = false) => {
   const q = norm(input)
   return (official ? OFFICIAL : BUBBLES).find(c =>
      norm(c.label) === q || norm(c.color) === q || norm(c.color.replace(/@Tonal$/i, ' Tonal')) === q
   )
}

const sections = (isPrefix, command) => {
   const base = `${isPrefix}${command}`
   return [
      { title: 'THEME SETTINGS ⚙️', rows: [{ title: '🗑️ Remove theme', description: 'Remove the shared group theme.', rowId: `${base} clear` }] },
      { title: 'OFFICIAL THEMES ✅', rows: OFFICIAL.map(t => ({ title: `${t.emoji} ${t.label}`, description: t.color, rowId: `${base} ${t.label}` })) },
      ...GROUPS.map(g => ({
         title: g.title,
         rows: g.colors.flatMap(c => {
            const rows = [{ title: `${c.emoji} ${c.label}`, description: c.color, rowId: `${base} bubble ${c.label}` }]
            if (c.color !== 'Default') {
               rows.push({ title: `${c.emoji} ${c.label} Tonal`, description: `${c.color}@Tonal`, rowId: `${base} bubble ${c.label} Tonal` })
            }
            return rows
         })
      }))
   ]
}

const failed = res => typeof res === 'string' && !res.startsWith('3EB0')

export const run = {
   usage: ['setcolor', 'setwp'],
   category: 'admin tools',
   async: async (m, {
      client,
      command,
      text,
      isPrefix
   }) => {
      try {
         if (command === 'setwp') {
            const q = m.quoted ? m.quoted : m
            const mime = (q.msg || q).mimetype || ''
            if (!/image\/(jpe?g|png)/.test(mime)) return client.reply(m.chat, 'Reply to or send a photo (jpg/png).', m)

            await client.sendReact(m.chat, '🕒', m.key)
            const buffer = await q.download()
            if (!buffer) return client.reply(m.chat, global.status.wrong, m)

            const res = await client.setGroupTheme(m.chat, { wallpaper: { type: 'image', image: buffer, dim: 0.5 } })
            if (failed(res)) return client.reply(m.chat, res, m)
            return client.sendReact(m.chat, '✅', m.key)
         }

         if (command === 'setcolor') {
            const value = String(text || '').trim()

            if (!value) {
               return client.replyList(m.chat, sections(isPrefix, command), m, {
                  title: '',
                  content: 'Choose a theme or bubble color for this group.',
                  button_text: 'Select theme',
                  footer: ''
               })
            }

            if (/^(clear|reset|remove|off)$/i.test(value)) {
               const res = await client.setGroupTheme(m.chat, { clear: true })
               if (failed(res)) return client.reply(m.chat, res, m)
               return client.sendReact(m.chat, '✅', m.key)
            }

            const [first, ...rest] = value.split(/\s+/)
            const isBubble = /^bubbles?$/i.test(first)
            const picked = find(isBubble ? rest.join(' ') : value, !isBubble)
            if (!picked) return client.reply(m.chat, `Color not found. Send *${isPrefix}${command}* to see the list.`, m)

            const res = await client.setGroupTheme(m.chat, { colorSchemeId: picked.color })
            if (failed(res)) return client.reply(m.chat, res, m)
            return client.reply(m.chat, `✅ Color *${picked.label}* applied.`, m)
         }
      } catch (e) {
         console.error(e)
         client.reply(m.chat, global.status.error, m)
      }
   },
   error: false,
   group: true,
   admin: true,
   botAdmin: true
}