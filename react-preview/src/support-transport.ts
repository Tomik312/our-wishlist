export type SupportTopic = "bug" | "idea" | "usability";
type Send = (topic: SupportTopic, message: string) => Promise<void>;
let transport: Send | undefined;
export const bindSupportTransport = (send: Send) => { transport = send; };
export async function sendSupport(topic: SupportTopic, message: string) {
  if (!transport) throw new Error("Support transport not initialized");
  await transport(topic, message);
}
