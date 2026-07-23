const PASSENGER = {
  initials: "MB",
  name: "Achin Aggarwal",
};

interface WebCheckinErrorDialogProps {
  validationStatus: boolean;
}

export default function WebCheckinErrorDialog({
  validationStatus,
}: WebCheckinErrorDialogProps) {
  const eligible = validationStatus;

  const title = eligible
    ? "Eligible for web check-in"
    : "Not eligible for web check-in";

  const summary = eligible
    ? "1 out of 2 passenger(s) are eligible for web checkin"
    : "1 out of 2 passenger(s) are not eligible for web checkin";

  const statusLabel = eligible ? "Eligible" : "Not Eligible";

  const message = eligible
    ? "Travel document(s) for the passenger(s) are valid for travel. You may proceed with web check-in."
    : "Travel document(s) for the passenger(s) are not yet valid for travel. Please proceed to the chatbot to resolve the issue.";

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden">
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none"
        aria-hidden="true"
      >
        {/* Base blue layer */}
        <div className="absolute inset-0 bg-[#f2f9ff]" />

        {/* Clouds image */}
        <div className="absolute top-0 left-0 w-full h-[350px] overflow-hidden opacity-40">
          <img
            src="/assets/pdp/shutterstock.png"
            alt=""
            className="w-full h-full object-cover object-center brightness-110"
          />
          {/* Fade into blue */}
          <div className="absolute bottom-0 left-0 w-full h-[180px] bg-gradient-to-b from-transparent to-[#f2f9ff]" />
        </div>
      </div>

      {/* Dialog */}
      <div className="relative z-10 w-3xl rounded-xl border border-[#E8E8E8] bg-white p-6">
        {/* Header */}
        <div>
          <p className="text-[16px] font-medium text-[#8C8C8C]">{title}</p>

          <h5 className="mt-1 text-[26px] font-semibold leading-[36px] tracking-[-0.2px]">
            {summary.split("web checkin")[0]}
            <span className="font-medium text-[#2FA84F]">web checkin</span>
          </h5>
        </div>

        {/* Passenger Row */}
        <div className="mt-8 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#D9F1FF] text-[14px] font-semibold text-[#1A1A1A]">
              {PASSENGER.initials}
            </div>
            <span className="text-[18px] font-semibold text-[#1A1A1A]">
              {PASSENGER.name}
            </span>
          </div>

          {eligible ? (
            <div className="rounded-full border border-[#2FA84F] bg-[#E8F5E9] px-3 py-1 text-[13px] font-medium text-[#2FA84F]">
              {statusLabel}
            </div>
          ) : (
            <div className="rounded-full border border-[#E0B94A] bg-[#FFF8E1] px-3 py-1 text-[13px] font-medium text-[#B8860B]">
              {statusLabel}
            </div>
          )}
        </div>

        {/* Message Box */}
        <div className="mt-5 rounded-xl bg-[#EAF7FF] px-6 py-5">
          <p className="text-center text-[15px] leading-[22px] text-[#666666]">
            {message}
          </p>
        </div>

        {/* Footer — shown only when eligible */}
        {eligible && (
          <div className="mt-6 flex justify-end">
            <button
              type="button"
              className="rounded-lg bg-[#000099] px-6 py-2.5 text-[15px] font-semibold text-white hover:bg-[#278f43] transition-colors"
            >
              Continue
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
