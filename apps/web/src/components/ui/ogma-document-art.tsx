import { LuBriefcaseBusiness, LuCheck, LuFileText } from "react-icons/lu";

interface OgmaDocumentArtProps {
  className?: string;
  backdropClassName?: string;
}

const OgmaDocumentArt = ({
  className,
  backdropClassName,
}: OgmaDocumentArtProps) => {
  const backdrop = backdropClassName ?? "border-white/25 bg-white/10";
  return (
    <div
      aria-hidden="true"
      className={`relative my-auto grid min-h-76 place-items-center [@media(min-height:740px)]:min-h-88 ${className ?? ""}`}
    >
      <div
        className={`absolute h-68 w-50 -translate-x-12 -rotate-12 rounded-2xl ${backdrop}`}
      />
      <div className="relative flex h-72 w-52 rotate-6 flex-col gap-5 rounded-2xl border border-white/80 bg-[#fdfaf7] p-5 text-ink shadow-2xl shadow-black/35">
        <div className="grid size-9 place-items-center rounded-lg bg-accent-soft text-accent">
          <LuFileText className="size-4" />
        </div>
        <div className="grid gap-2">
          <span className="h-2.5 w-3/4 rounded-full bg-[#4b3560]" />
          <span className="h-1.5 w-1/2 rounded-full bg-[#b49dc5]" />
        </div>
        <div className="grid gap-2 border-t border-line pt-4">
          <span className="h-1.5 w-1/3 rounded-full bg-[#7d6396]" />
          <span className="h-1.5 w-full rounded-full bg-line" />
          <span className="h-1.5 w-5/6 rounded-full bg-line" />
          <span className="h-1.5 w-full rounded-full bg-line" />
        </div>
        <div className="grid gap-2 border-t border-line pt-4">
          <span className="h-1.5 w-1/3 rounded-full bg-[#7d6396]" />
          <span className="h-1.5 w-full rounded-full bg-line" />
          <span className="h-1.5 w-3/4 rounded-full bg-line" />
        </div>
      </div>
      <div className="absolute top-[62%] left-[57%] flex items-center gap-3 rounded-xl border border-white/25 bg-[#3b2a4f] px-3 py-2.5 shadow-xl shadow-black/25">
        <div className="grid size-7 place-items-center rounded-md bg-white/15">
          <LuBriefcaseBusiness className="size-3.5" />
        </div>
        <div className="grid w-11 gap-1.5">
          <span className="h-1.5 rounded-full bg-white/75" />
          <span className="h-1 w-2/3 rounded-full bg-white/35" />
        </div>
        <LuCheck className="size-3.5 text-[#c5ebd7]" />
      </div>
    </div>
  );
};

export { OgmaDocumentArt };
