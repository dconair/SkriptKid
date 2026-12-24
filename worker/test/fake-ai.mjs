import { WorkerEntrypoint } from 'cloudflare:workers'

/** Nachbau von Workers AI: gibt zurück, was angekommen ist, statt zu rechnen. */
export default class extends WorkerEntrypoint {
  async run(model, input) {
    if (!input.multipart) return { text: JSON.stringify({ model, bytes: atob(input.audio).length, language: input.language, prompt: input.initial_prompt }) }
    const form = await new Response(input.multipart.body, { headers: { 'content-type': input.multipart.contentType } }).formData()
    if (form.get('prompt').includes('KONTINGENT')) throw new Error('4006: you have used up your daily free allocation of 10,000 neurons')
    return { image: btoa(JSON.stringify({ model, ...Object.fromEntries(['prompt', 'width', 'height', 'seed'].map((k) => [k, form.get(k)])), image: form.get('input_image_0')?.size })) }
  }
}
