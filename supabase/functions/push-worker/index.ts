import { createClient } from 'npm:@supabase/supabase-js@2.117.1'
import webpush from 'npm:web-push@3.6.7'
import { createPushHandler } from './handler.js'

Deno.serve(createPushHandler({
  getEnv: (name: string) => Deno.env.get(name),
  createClient,
  sendNotification: webpush.sendNotification.bind(webpush),
}))
