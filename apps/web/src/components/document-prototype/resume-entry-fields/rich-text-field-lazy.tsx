import dynamic from "next/dynamic";
import { RichTextSkeleton } from "@/components/skeletons/rich-text-skeleton";
const RichTextField = dynamic(
  () => import("../rich-text-field").then((module) => module.RichTextField),
  { loading: () => <RichTextSkeleton /> },
);
export { RichTextField };
