import { Inbox } from "./inbox";

export const metadata = { title: "Messages" };

/** Every customer conversation in one place: confirmations, replies and questions, answered like a chat. */
export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  return <Inbox initialContactId={c && /^[A-Za-z0-9]{10,40}$/.test(c) ? c : null} />;
}
