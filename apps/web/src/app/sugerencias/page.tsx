import { FeedbackForm } from "@/modules/reclamaciones/forms";
import { publicMetadata } from "@/lib/seo";
export const generateMetadata = () => publicMetadata("/sugerencias");
export default function Page() { return <FeedbackForm />; }
