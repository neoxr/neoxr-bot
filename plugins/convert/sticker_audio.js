import { Converter } from '@neoxr/wb'

const queue = new Map()
const TTL = 1 * 60 * 1000
const MAX_SECONDS = 10

const getEntry = (sender) => {
   const data = queue.get(sender)
   if (!data) return null
   if (Date.now() - data.time > TTL) {
      queue.delete(sender)
      return null
   }
   return data
}

export const run = {
   usage: ['stcaudio'],
   hidden: ['saudio', 'sa'],
   category: 'converter',
   async: async (m, {
      client,
      isPrefix,
      command,
      setting: exif,
      Utils,
      limitter
   }) => {
      try {
         const q = m?.quoted ?? m
         const mime = (q.msg || q).mimetype ?? ''
         const seconds = (q.msg || q).seconds ?? 0

         const metadata = {
            packname: exif.sk_pack,
            author: exif.sk_author,
            meta: true
         }

         const options = {
            seconds: MAX_SECONDS,
            fps: 12
         }

         if (!queue.has(m.sender) && /video/.test(mime)) {
            if (seconds > MAX_SECONDS) {
               return client.reply(m.chat, Utils.texted('bold', `❌ Maximum video duration is ${MAX_SECONDS} seconds.`), m)
            }

            client.sendReact(m.chat, '🕒', m.key)

            const media = await q.download()
            if (!media) return client.reply(m.chat, global.status.wrong, m)

            const audio = await Converter.toAudio(media, { seconds: MAX_SECONDS })

            const hasExif = Boolean(metadata.packname || metadata.author)
            let converted = hasExif
               ? await Converter.writeExifVid(media, metadata, options)
               : await Converter.videoToWebp(media, options)

            await client.sendStickerAudio(m.chat, audio, converted, m)

            return limitter()
         }

         if (/audio/.test(mime)) {
            if (seconds > MAX_SECONDS) {
               return client.reply(m.chat, Utils.texted('bold', `❌ Maximum audio duration is ${MAX_SECONDS} seconds.`), m)
            }

            client.sendReact(m.chat, '🕒', m.key)

            const audio = await q.download()
            if (!audio) return client.reply(m.chat, global.status.wrong, m)

            queue.set(m.sender, { audio, time: Date.now() })
            return client.reply(m.chat, Utils.texted('bold', `✅ Audio saved. Now send a photo/video/gif/sticker (max ${MAX_SECONDS} seconds) with the caption ${isPrefix + command}, or reply to one with ${isPrefix + command} (valid for 1 minutes).`), m)
         }

         if (/image\/(jpe?g|png|gif|webp)|video/.test(mime)) {
            const data = getEntry(m.sender)
            if (!data) return client.reply(m.chat, Utils.texted('bold', `❌ Send an audio first with the caption ${isPrefix + command}`), m)

            if (/video/.test(mime) && seconds > MAX_SECONDS) {
               return client.reply(m.chat, Utils.texted('bold', `❌ Maximum video duration is ${MAX_SECONDS} seconds.`), m)
            }

            queue.delete(m.sender)

            client.sendReact(m.chat, '🕒', m.key)

            const media = await q.download()
            if (!media) return client.reply(m.chat, global.status.wrong, m)

            const hasExif = Boolean(metadata.packname || metadata.author)
            let converted

            if (/image\/webp/.test(mime)) {
               converted = hasExif
                  ? await Converter.writeExifWebp(media, metadata)
                  : media
            } else if (/image\/(jpe?g|png|gif)/.test(mime)) {
               converted = hasExif
                  ? await Converter.writeExifImg(media, metadata)
                  : await Converter.imageToWebp(media)
            } else {
               converted = hasExif
                  ? await Converter.writeExifVid(media, metadata, options)
                  : await Converter.videoToWebp(media, options)
            }

            await client.sendStickerAudio(m.chat, data.audio, converted, m)

            return limitter()
         }

         client.reply(m.chat, Utils.texted('bold', `❌ Send or reply to an audio (max ${MAX_SECONDS} seconds) with the caption ${isPrefix + command} to get started.`), m)
      } catch (e) {
         console.error(e)
         client.reply(m.chat, global.status.error, m)
      }
   },
   error: false,
   limit: true
}
