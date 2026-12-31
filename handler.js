import { Utils, Scraper, Cooldown, Spam, Config } from '@neoxr/wb'
import cron from 'node-cron'
import path from 'path'

const cooldown = new Cooldown(Config.cooldown)
const spam = new Spam({
   RESET_TIMER: Config.cooldown,
   HOLD_TIMER: Config.timeout,
   HOLD_THRESHOLD: Config.hold_threshold,
   PERMANENT_THRESHOLD: Config.permanent_threshold,
   NOTIFY_THRESHOLD: Config.notify_threshold,
   BANNED_THRESHOLD: Config.banned_threshold
})

import schema from './lib/schema.js'

if (!global.typo) global.typo = new Map()

const autoDownloadSeen = new Map()
const AUTO_DOWNLOAD_DEDUPE_TTL = 30 * 1000

const getDuplicateAutoDownloadLinks = (m, body, Utils, enabled) => {
   if (!enabled) return new Set()
   const links = body ? Utils.generateLink(body) || [] : []
   const socialLinks = [...new Set(links.filter(link => Utils.socmed(link)).map(link =>
      link.split('#')[0].split('?')[0].replace(/\/$/, '').toLowerCase()
   ))]
   if (!socialLinks.length) return new Set()

   const now = Date.now()
   for (const [key, time] of autoDownloadSeen) {
      if (now - time > AUTO_DOWNLOAD_DEDUPE_TTL) autoDownloadSeen.delete(key)
   }

   const duplicates = new Set()
   for (const link of socialLinks) {
      const key = `${m.chat}:${m.sender}:${link}`
      const previous = autoDownloadSeen.get(key)
      if (previous !== undefined && now - previous <= AUTO_DOWNLOAD_DEDUPE_TTL) {
         duplicates.add(link)
      } else {
         if (autoDownloadSeen.size >= 1000) autoDownloadSeen.delete(autoDownloadSeen.keys().next().value)
         autoDownloadSeen.set(key, now)
      }
   }
   return duplicates
}

export default async (client, ctx) => {
   let { store, m, body, prefix, plugins, commands, args, command, text, prefixes, core, system } = ctx
   try {
      const [groupMetadata, blockList] = await Promise.all([
         m.isGroup ? client.resolveGroupMetadata(m.chat) : Promise.resolve({}),
         client.fetchBlocklist().catch(() => [])
      ])

      schema(m, Config)

      const groupSet = global.db.groups.get(m.chat)
      const chats = global.db.chats.get(m.chat)
      const users = global.db.users.get(m.sender)
      const setting = global.db.setting

      const owners = [
         Config.owner,
         client.decodeJid(client.user?.id).replace(/@.+/, ''),
         client.decodeJid(client.user?.lid).replace(/@.+/, ''),
         ...(setting?.owners || [])
      ]

      const isOwner = Utils.hasRole(m, owners)
      const isPrem = users && users.premium || isOwner
      const participants = m.isGroup ? groupMetadata ? client.lidParser(groupMetadata.participants) : [] : [] || []
      const admins = m.isGroup ? client.getAdmin(participants) : []
      const isAdmin = m.isGroup ? admins.includes(m.sender) : false
      const isBotAdmin = m.isGroup ? admins.includes((client.user.id.split`:`[0]) + '@s.whatsapp.net') : false

      if (body && !isNaN(body) && global.typo.has(m.sender)) {
         let session = global.typo.get(m.sender)
         let choice = parseInt(body) - 1

         if (session.commands && session.commands[choice]) {
            let selectedCommand = session.commands[choice]
            clearTimeout(session.timeout)

            command = selectedCommand
            prefix = session.prefix
            text = session.text || ''
            args = session.args || []
            body = prefix + command + (text ? ' ' + text : '')

            if (session.quoted) {
               m.quoted = session.quoted
            }

            ctx.command = command
            ctx.prefix = prefix
            ctx.body = body
            ctx.args = args
            ctx.text = text
            if (ctx.core) {
               ctx.core.prefix = prefix
               ctx.core.command = command
            }

            global.typo.delete(m.sender)
            await client.reply(m.chat, `🚀 Executing *${prefix + command}*...`, m)
         }
      }

      const isSpam = spam.detection(client, m, {
         prefix, command, commands, users, cooldown,
         show: 'all',
         banned_times: users?.ban_times,
         exception: isOwner || isPrem,
         store
      })

      plugins = Object.fromEntries(Object.entries(plugins).filter(([dir, _]) => !setting.pluginDisable.includes(path.basename(dir, '.js'))))

      if (!setting.online) client.sendPresenceUpdate('unavailable', m.chat)
      if (setting.online) {
         client.sendPresenceUpdate('available', m.chat)
         client.readMessages([m.key])
      }
      if (m.isGroup && !isBotAdmin) {
         groupSet.localonly = false
      }
      if (!setting.multiprefix) setting.noprefix = false
      if (setting.debug && !m.fromMe && isOwner) client.reply(m.chat, Utils.jsonFormat(m), m)
      if (m.isGroup) groupSet.activity = new Date() * 1
      if (!users) return
      if (users) {
         if (!users.lid) {
            users.lid = m.isGroup ? m?.key?.participant : m.chat
         }
         users.name = m.pushName
         users.lastseen = new Date() * 1
      }
      const validLids = new Set(global.db.users.map(item => item.lid).filter(lid => lid !== null))
      global.db.users = global.db.users.filter(item => {
         if (item.lid !== null) return true
         return !validLids.has(item.jid)
      })
      if (chats) {
         chats.chat += 1
         chats.lastseen = new Date * 1
      }
      if (m.isGroup && !m.isBot && users && users.afk > -1) {
         client.reply(m.chat, `You are back online after being offline for : ${Utils.texted('bold', Utils.toTime(new Date - users.afk))}\n\n• ${Utils.texted('bold', 'Reason')}: ${users.afkReason ? users.afkReason : '-'}`, m)
         users.afk = -1
         users.afkReason = ''
         users.afkObj = {}
      }
      cron.schedule('00 00 * * *', () => {
         setting.lastReset = new Date * 1
         global.db.users.filter(v => v.limit < Config.limit && !v.premium).map(v => v.limit = Config.limit)
         Object.entries(global.db.statistic).map(([_, prop]) => prop.today = 0)
      }, {
         scheduled: true,
         timezone: process.env.TZ
      })
      if (m.isGroup && !m.fromMe) {
         let now = new Date() * 1
         if (!groupSet.member[m.sender]) {
            groupSet.member[m.sender] = {
               lastseen: now,
               warning: 0
            }
         } else {
            groupSet.member[m.sender].lastseen = now
         }
      }
      if (body && !setting.self && core.prefix != setting.onlyprefix && commands.includes(core.command) && !setting.multiprefix && !Config.evaluate_chars.includes(core.command)) return client.reply(m.chat, `❌ *Incorrect prefix!*, this bot uses prefix : *[ ${setting.onlyprefix} ]*\n\n➠ ${setting.onlyprefix + core.command} ${text || ''}`, m)

      const matcher = Utils.matcher(command, commands).filter(v => v.accuracy >= 60)
      if (prefix && !commands.includes(command) && matcher.length > 0 && !setting.self) {
         if (!m.isGroup || (m.isGroup && !groupSet.mute)) {

            if (global.typo.has(m.sender)) clearTimeout(global.typo.get(m.sender).timeout)

            let mime = (m.quoted ? m.quoted.mtype : m.mtype)
            let isMedia = /image|video|sticker|audio|document/.test(mime)

            global.typo.set(m.sender, {
               commands: matcher.slice(0, 3).map(v => v.string),
               prefix: prefix,
               text: text,
               args: args,
               quoted: m.quoted ? m.quoted : (isMedia ? m : null),
               timeout: setTimeout(() => {
                  global.typo.delete(m.sender)
               }, 180000)
            })

            let caption = `❌ *Command not found.* Did you mean :\n\n`
            caption += global.typo.get(m.sender).commands.map((v, i) => `*${i + 1}.* ${prefix + v} (${matcher[i].accuracy}%)`).join('\n')
            caption += `\n\n> Reply with the *number* to execute. (Expires in 3 minutes)`

            return client.reply(m.chat, caption, m)
         }
      }

      if (
         body && prefix && commands.includes(command) && setting.multiprefix && setting.prefix.includes(prefix) ||
         body && !prefix && commands.includes(command) && setting.noprefix ||
         body && prefix && commands.includes(command) && !setting.multiprefix && setting.onlyprefix === prefix ||
         body && !prefix && commands.includes(command) && Config.evaluate_chars.includes(command)
      ) {
         if (setting.error.includes(command)) return client.reply(m.chat, Utils.texted('bold', `❌ Command _${(prefix ? prefix : '') + command}_ disabled.`), m)
         if (!m.isGroup && Config.blocks.some(no => m.sender?.startsWith(no))) return client.updateBlockStatus(m.sender, 'block')
         if (commands.includes(command)) {
            users.hit += 1
            users.usebot = new Date() * 1
            Utils.hitstat(command, m.sender)
         }
         const is_commands = Object.fromEntries(Object.entries(plugins).filter(([name, prop]) => prop.run.usage))
         for (const [pluginPath, pluginData] of Object.entries(is_commands)) {
            const name = path.basename(pluginPath, '.js')
            const cmd = pluginData.run
            const turn = cmd.usage instanceof Array ? cmd.usage.includes(command) : cmd.usage instanceof String ? cmd.usage == command : false
            const turn_hidden = cmd.hidden instanceof Array ? cmd.hidden.includes(command) : cmd.hidden instanceof String ? cmd.hidden == command : false
            if (!turn && !turn_hidden) continue
            if (m.isBot || m.chat.endsWith('broadcast') || /edit/.test(m.mtype)) continue

            let allowed = true

            if (setting.self && !isOwner && !m.fromMe) allowed = false

            if (allowed && !m.isGroup && !['owner'].includes(name) && chats && !isPrem && !users.banned && new Date() * 1 - chats.lastchat < Config.timeout) allowed = false

            if (allowed && !m.isGroup && !['owner', 'menfess', 'scan', 'verify', 'payment', 'premium'].includes(name) && chats && !isPrem && !users.banned && setting.groupmode) {
               client.sendMessageModify(m.chat, `⚠️ Using bot in private chat only for premium user, want to upgrade to premium plan ? send *${prefixes[0]}premium* to see benefit and prices.`, m, {
                  largeThumb: true,
                  thumbnail: 'https://telegra.ph/file/0b32e0a0bb3b81fef9838.jpg',
                  type: 'preview-link',
                  ratio: 'landscape',
                  url: setting.link,
                  icon: setting.icon ? Utils.isUrl(setting.icon) ? setting.icon : Buffer.from(setting.icon, 'base64') : null
               }).then(() => chats.lastchat = new Date() * 1)
               allowed = false
            }

            if (allowed && !['me', 'owner', 'exec'].includes(name) && users && (users.banned || new Date - users.ban_temporary < Config.timeout)) {
               client.reply(m.chat, Utils.texted('bold', `⚠️ ${isSpam.msg}`), m)
               allowed = false
            }

            if (allowed && m.isGroup && !['activation', 'groupinfo'].includes(name) && groupSet.mute) allowed = false

            if (allowed && cmd.owner && !isOwner) {
               client.reply(m.chat, global.status.owner, m)
               allowed = false
            }

            if (allowed && cmd.restrict && !isPrem && !isOwner && text && new RegExp('\\b' + setting.toxic.join('\\b|\\b') + '\\b').test(text.toLowerCase())) {
               client.reply(m.chat, `⚠️ You violated the *Terms & Conditions* of using bots by using blacklisted keywords, as a penalty for your violation being blocked and banned.`, m).then(() => {
                  users.banned = true
                  client.updateBlockStatus(m.sender, 'block')
               })
               allowed = false
            }

            if (allowed && setting.antispam && isSpam && /(BANNED|NOTIFY)/.test(isSpam.state)) {
               client.reply(m.chat, Utils.texted('bold', `⚠️ ${isSpam.msg}`), m)
               allowed = false
            }

            if (allowed && setting.antispam && isSpam && /HOLD/.test(isSpam.state)) allowed = false

            if (allowed && cmd.premium && !isPrem) {
               client.reply(m.chat, global.status.premium, m)
               allowed = false
            }

            if (allowed && cmd.limit && users.limit < 1) {
               client.reply(m.chat, `⚠️ You reached the limit and will be reset at 00.00\n\nTo get more limits upgrade to premium plans.`, m).then(() => users.premium = false)
               allowed = false
            }

            let limitCost = 0
            if (allowed && cmd.limit) {
               limitCost = cmd.limit.constructor.name == 'Boolean' ? 1 : cmd.limit
               if (users.limit < limitCost) {
                  client.reply(m.chat, Utils.texted('bold', `⚠️ Your limit is not enough to use this feature.`), m)
                  allowed = false
               }
            }

            if (allowed) {
               if (cmd.group && !m.isGroup) {
                  client.reply(m.chat, global.status.group, m)
                  allowed = false
               } else if (cmd.botAdmin && !isBotAdmin) {
                  client.reply(m.chat, global.status.botAdmin, m)
                  allowed = false
               } else if (cmd.admin && !isAdmin) {
                  client.reply(m.chat, global.status.admin, m)
                  allowed = false
               }
            }

            if (allowed && cmd.private && m.isGroup) {
               client.reply(m.chat, global.status.private, m)
               allowed = false
            }

            if (allowed) {
               const pluginParams = { client, args, text, isPrefix: prefix, prefixes, command, groupMetadata, participants, users, chats, groupSet, setting, isOwner, isAdmin, isBotAdmin, plugins: Object.fromEntries(Object.entries(plugins).filter(([name, _]) => !setting.pluginDisable.includes(name))), blockList, Config, ctx, store, system, Utils, Scraper }
               const exempt = ['game', 'rpg'].includes(cmd.category)

               if (limitCost > 0 && !exempt) {
                  const reservation = { cost: limitCost, committed: false, settled: false }
                  users.limit -= limitCost

                  pluginParams.limitter = () => {
                     if (reservation.committed) return
                     reservation.committed = true
                     if (reservation.settled) users.limit = Math.max(0, users.limit - reservation.cost)
                  }

                  Promise.resolve(cmd.async(m, pluginParams))
                     .catch(e => {
                        console.error(e)
                        client.reply(m.chat, global.status.error, m)
                     })
                     .finally(() => {
                        reservation.settled = true
                        if (!reservation.committed) users.limit += reservation.cost
                     })
               } else {
                  if (limitCost > 0) users.limit -= limitCost
                  pluginParams.limitter = () => { }
                  cmd.async(m, pluginParams)
               }
               break
            }
         }
      } else {
         const duplicateAutoDownloadLinks = getDuplicateAutoDownloadLinks(m, body, Utils, setting.autodownload)
         const is_events = Object.fromEntries(Object.entries(plugins).filter(([name, prop]) => !prop.run.usage))
         for (const [pluginPath, pluginData] of Object.entries(is_events)) {
            const name = path.basename(pluginPath, '.js')
            const event = pluginData.run
            if ((m.fromMe && m.isBot) || m.chat.endsWith('broadcast') || /pollUpdate/.test(m.mtype)) continue
            if (!m.isGroup && Config.blocks.some(no => m.sender.startsWith(no))) return client.updateBlockStatus(m.sender, 'block')
            if (setting.self && !['menfess_ev', 'anti_link', 'anti_tagall', 'anti_virtex', 'filter'].includes(event.pluginName) && !isOwner && !m.fromMe) continue
            if (!['anti_link', 'anti_tagall', 'anti_virtex', 'filter'].includes(name) && users && (users.banned || new Date - users.ban_temporary < Config.timeout)) continue
            if (!['anti_link', 'anti_tagall', 'anti_virtex', 'filter'].includes(name) && groupSet && groupSet.mute) continue
            if (!m.isGroup && !['menfess_ev', 'chatbot', 'auto_download'].includes(name) && chats && !isPrem && !users.banned && new Date() * 1 - chats.lastchat < Config.timeout) continue
            if (!m.isGroup && setting.groupmode && !['system_ev', 'menfess_ev', 'chatbot', 'auto_download'].includes(name) && !isPrem) return client.sendMessageModify(m.chat, `⚠️ Using bot in private chat only for premium user, want to upgrade to premium plan ? send *${prefixes[0]}premium* to see benefit and prices.`, m, {
               largeThumb: true,
               thumbnail: await Utils.fetchAsBuffer('https://telegra.ph/file/0b32e0a0bb3b81fef9838.jpg'),
               url: setting.link
            }).then(() => chats.lastchat = new Date() * 1)
            if (setting.antispam && isSpam && /(NOTIFY)/.test(isSpam.state)) {
               client.reply(m.chat, Utils.texted('bold', `⚠️ ${isSpam.msg}`), m)
               return
            }
            if (setting.antispam && isSpam && /HOLD/.test(isSpam.state)) continue
            if (event.error) continue
            if (event.download && duplicateAutoDownloadLinks.size) {
               const eventLinks = body ? Utils.generateLink(body) || [] : []
               const hasDuplicateLink = eventLinks.some(link => {
                  const normalized = link.split('#')[0].split('?')[0].replace(/\/$/, '').toLowerCase()
                  return duplicateAutoDownloadLinks.has(normalized)
               })
               if (hasDuplicateLink) continue
            }
            if (event.owner && !isOwner) continue
            if (event.group && !m.isGroup) continue
            if (event.limit && !event.game && users.limit < 1 && body && Utils.generateLink(body) && Utils.generateLink(body).some(v => Utils.socmed(v))) return client.reply(m.chat, `⚠️ You reached the limit and will be reset at 00.00\n\nTo get more limits upgrade to premium plan.`, m).then(() => {
               users.premium = false
               users.expired = 0
            })
            if (event.botAdmin && !isBotAdmin) continue
            if (event.admin && !isAdmin) continue
            if (event.private && m.isGroup) continue
            if (event.download && body && Utils.socmed(body) && !setting.autodownload && Utils.generateLink(body) && Utils.generateLink(body).some(v => Utils.socmed(v))) continue

            let charged = false
            const limitter = event.limit ? () => {
               if (charged) return
               charged = true
               users.limit = Math.max(0, users.limit - 1)
            } : () => { }

            Promise.resolve(event.async(m, { client, body, prefixes, groupMetadata, participants, users, chats, groupSet, setting, isOwner, isAdmin, isBotAdmin, plugins: Object.fromEntries(Object.entries(plugins).filter(([name, _]) => !setting.pluginDisable.includes(name))), blockList, Config, ctx, store, system, Utils, Scraper, limitter })).catch(e => {
               console.error(e)
               client.reply(m.chat, global.status.error, m)
            })
         }
      }
   } catch (e) {
      Utils.printError(e)
   }
}