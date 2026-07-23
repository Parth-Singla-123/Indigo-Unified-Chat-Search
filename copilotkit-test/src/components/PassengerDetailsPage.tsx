"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CopilotSidebar, useChatContext } from "@copilotkit/react-ui";
import { useCopilotAction, useCopilotReadable } from "@copilotkit/react-core";
import { CustomAssistantMessage } from "@/components/CustomAssistantMessage";
import { CustomUserMessage } from "@/components/CustomUserMessage";
import { CustomInput } from "@/components/CustomInput";
import { CustomHeader } from "@/components/CustomHeader";
import { TTSProvider, useTTSContext } from "@/lib/TTSContext";
import { ToolCallIndicator } from "@/components/ToolCallIndicator";

type PassengerType = "adult" | "senior" | "child" | "infant";

type PassengerCounts = {
  adultCitizen: number;
  child: number;
  seniorCitizen: number;
  disabledPerson: number;
};

const DEFAULT_COUNTS: PassengerCounts = {
  adultCitizen: 1,
  child: 0,
  seniorCitizen: 0,
  disabledPerson: 0,
};

interface PassengerData {
  type: PassengerType;
  label: string;
  gender: "male" | "female" | "";
  name: string;
  lastName: string;
  dob: string;
  specialAssistanceOpen: boolean;
  bluchipOpen: boolean;
}

function createAdultPassenger(index: number): PassengerData {
  return {
    type: "adult",
    label: `Adult ${index + 1}`,
    gender: "",
    name: "",
    lastName: "",
    dob: "",
    specialAssistanceOpen: false,
    bluchipOpen: false,
  };
}

function createPassenger(
  type: PassengerType,
  label: string,
  specialAssistanceOpen = false,
): PassengerData {
  return {
    type,
    label,
    gender: "",
    name: "",
    lastName: "",
    dob: "",
    specialAssistanceOpen,
    bluchipOpen: false,
  };
}

function sanitizeCount(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value || "", 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.max(0, Math.min(9, parsed));
}

function buildPassengersFromCounts(counts: PassengerCounts): PassengerData[] {
  const items: PassengerData[] = [];

  for (let i = 0; i < counts.adultCitizen; i++) {
    items.push(createPassenger("adult", `Adult ${i + 1}`));
  }
  for (let i = 0; i < counts.child; i++) {
    items.push(createPassenger("child", `Child ${i + 1}`));
  }
  for (let i = 0; i < counts.seniorCitizen; i++) {
    items.push(createPassenger("senior", `Senior Citizen ${i + 1}`));
  }
  for (let i = 0; i < counts.disabledPerson; i++) {
    items.push(createPassenger("adult", `Disabled Person ${i + 1}`, true));
  }

  return items.length ? items : DEFAULT_PASSENGERS;
}

const DEFAULT_PASSENGERS: PassengerData[] = [
  createAdultPassenger(0),
  // {
  //   type: "adult",
  //   label: "Adult 2",
  //   gender: "",
  //   name: "",
  //   lastName: "",
  //   dob: "",
  //   specialAssistanceOpen: false,
  //   bluchipOpen: false,
  // },
  // {
  //   type: "adult",
  //   label: "Adult 3",
  //   gender: "",
  //   name: "",
  //   lastName: "",
  //   dob: "",
  //   specialAssistanceOpen: false,
  //   bluchipOpen: false,
  // },
  // {
  //   type: "adult",
  //   label: "Adult 4",
  //   gender: "",
  //   name: "",
  //   lastName: "",
  //   dob: "",
  //   specialAssistanceOpen: false,
  //   bluchipOpen: false,
  // },
  // {
  //   type: "child",
  //   label: "Child",
  //   gender: "",
  //   name: "",
  //   lastName: "",
  //   dob: "",
  //   specialAssistanceOpen: false,
  //   bluchipOpen: false,
  // },
  // {
  //   type: "infant",
  //   label: "Infant",
  //   gender: "",
  //   name: "",
  //   lastName: "",
  //   dob: "",
  //   specialAssistanceOpen: false,
  //   bluchipOpen: false,
  // },
];

const JOURNEY_DETAILS = {
  type: "roundTrip" as const,
  departure: {
    from: "DEL",
    fromCity: "Delhi",
    fromAirport: "Indira Gandhi International Airport",
    fromTerminal: "T2",
    to: "BOM",
    toCity: "Mumbai",
    toAirport: "Chhatrapati Shivaji International Airport",
    toTerminal: "T1",
    date: "Wed, Dec 4 2025",
    departureTime: "13:05",
    arrivalTime: "14:05",
    travelTime: "01hr 20min",
    flight: "6E824",
    aircraft: "A320",
    fareType: "Flexi plus | Economy",
    baggage: { checkin: "15KG", cabin: "7KG" },
  },
  return: {
    from: "BOM",
    fromCity: "Mumbai",
    fromAirport: "Chhatrapati Shivaji International Airport",
    fromTerminal: "T1",
    to: "DEL",
    toCity: "Delhi",
    toAirport: "Indira Gandhi International Airport",
    toTerminal: "T2",
    date: "Wed, Dec 20 2025",
    departureTime: "14:05",
    arrivalTime: "15:05",
    travelTime: "01hr 20min",
    flight: "6E824",
    aircraft: "A320",
    fareType: "IndiGo UpFront | Economy",
    baggage: { checkin: "15KG", cabin: "7KG" },
  },
  class: "Economy",
  totalFare: "₹5,373",
  passengerSummary: "3 Adults",
};

/** Bridges useChatContext → TTSContext so TTS stops on close and auto-play fires on open. */
function ChatOpenTracker() {
  const { open } = useChatContext();
  const { setChatOpen } = useTTSContext();
  const prevOpenRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (prevOpenRef.current === open) return;
    prevOpenRef.current = open;
    setChatOpen(open);
  }, [open, setChatOpen]);

  return null;
}

export default function PassengerDetailsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const prefill = useMemo(() => {
    const counts: PassengerCounts = {
      adultCitizen: sanitizeCount(searchParams.get("adultCitizen"), DEFAULT_COUNTS.adultCitizen),
      child: sanitizeCount(searchParams.get("child"), DEFAULT_COUNTS.child),
      seniorCitizen: sanitizeCount(searchParams.get("seniorCitizen"), DEFAULT_COUNTS.seniorCitizen),
      disabledPerson: sanitizeCount(searchParams.get("disabledPerson"), DEFAULT_COUNTS.disabledPerson),
    };

    return {
      origin: (searchParams.get("origin") || JOURNEY_DETAILS.departure.from).toUpperCase(),
      destination: (searchParams.get("destination") || JOURNEY_DETAILS.departure.to).toUpperCase(),
      date: searchParams.get("date") || JOURNEY_DETAILS.departure.date,
      fare: searchParams.get("fare") || JOURNEY_DETAILS.totalFare,
      counts,
    };
  }, [searchParams]);

  const initialPassengers = useMemo(
    () => buildPassengersFromCounts(prefill.counts),
    [prefill.counts],
  );

  const [passengers, setPassengers] =
    useState<PassengerData[]>(initialPassengers);
  const [passengerCount, setPassengerCount] = useState<number>(
    initialPassengers.length,
  );
  const [expandedPassenger, setExpandedPassenger] = useState<number | null>(
    null,
  );
  const [contactDetails, setContactDetails] = useState({
    phone: "",
    email: "",
  });
  const [euCitizen, setEuCitizen] = useState<"yes" | "no" | null>(null);
  const [checkboxes, setCheckboxes] = useState({
    terms: false,
    marketing: false,
    whatsapp: false,
  });
  const [fareHoldOption, setFareHoldOption] = useState<
    "50" | "72" | "96" | null
  >(null);
  const [departureOpen, setDepartureOpen] = useState(true);
  const [returnOpen, setReturnOpen] = useState(true);

  const passengerSummary = useMemo(() => {
    const counts = passengers.reduce(
      (acc, passenger) => {
        if (passenger.label.startsWith("Disabled Person")) {
          acc.disabled += 1;
        } else if (passenger.type === "child") {
          acc.child += 1;
        } else if (passenger.type === "senior") {
          acc.senior += 1;
        } else {
          acc.adult += 1;
        }
        return acc;
      },
      { adult: 0, child: 0, senior: 0, disabled: 0 },
    );

    const parts: string[] = [];
    if (counts.adult) parts.push(`${counts.adult} Adult${counts.adult > 1 ? "s" : ""}`);
    if (counts.child) parts.push(`${counts.child} Child${counts.child > 1 ? "ren" : ""}`);
    if (counts.senior) parts.push(`${counts.senior} Senior Citizen${counts.senior > 1 ? "s" : ""}`);
    if (counts.disabled) parts.push(`${counts.disabled} Disabled Person${counts.disabled > 1 ? "s" : ""}`);
    return parts.join(", ") || "1 Adult";
  }, [passengers]);

  const updatePassengerCount = (nextCount: number) => {
    const clamped = Math.max(1, Math.min(9, nextCount));
    setPassengerCount(clamped);
    setPassengers((prev) => {
      if (clamped === prev.length) return prev;

      const nextPassengers: PassengerData[] = Array.from(
        { length: clamped },
        (_, idx) => {
          const existing = prev[idx];
          if (!existing) return createAdultPassenger(idx);
          return {
            ...existing,
            type: "adult",
            label: `Adult ${idx + 1}`,
          };
        },
      );

      return nextPassengers;
    });

    setExpandedPassenger((prev) => {
      if (prev == null) return prev;
      return prev >= clamped ? clamped - 1 : prev;
    });
  };

  // Refs for auto-scroll when agent fills form sections
  const passengerRefs = useRef<(HTMLDivElement | null)[]>([]);
  const contactSectionRef = useRef<HTMLDivElement | null>(null);
  const termsSectionRef = useRef<HTMLDivElement | null>(null);

  const togglePassenger = (index: number) => {
    setExpandedPassenger(expandedPassenger === index ? null : index);
  };

  const updatePassenger = (
    index: number,
    field: keyof PassengerData,
    value: string | boolean,
  ) => {
    setPassengers((prev) =>
      prev.map((p, i) => (i === index ? { ...p, [field]: value } : p)),
    );
  };

  // Merged form validation: computes isFormValid + detailed missing items for the agent
  const { isFormValid, formValidationDetails } = useMemo(() => {
    const missingItems: string[] = [];
    let completedCount = 0;

    passengers.forEach((p) => {
      const missing: string[] = [];
      if (!p.name.trim()) missing.push("name");
      if (!p.lastName.trim()) missing.push("lastName");
      const needsDob =
        p.type === "senior" || p.type === "child" || p.type === "infant";
      if (needsDob && !p.dob.trim()) missing.push("dateOfBirth");
      if (missing.length > 0) {
        missingItems.push(`${p.label}: ${missing.join(", ")}`);
      } else {
        completedCount++;
      }
    });

    if (!contactDetails.phone.trim())
      missingItems.push("Contact: phone number");
    if (!contactDetails.email.trim())
      missingItems.push("Contact: email address");
    if (!checkboxes.terms) missingItems.push("Terms & conditions not accepted");

    const allPassengersValid = completedCount === passengers.length;
    const hasContact =
      contactDetails.phone.trim() !== "" && contactDetails.email.trim() !== "";
    const isFormValid = allPassengersValid && hasContact && checkboxes.terms;

    return {
      isFormValid,
      formValidationDetails: { missingItems, completedCount },
    };
  }, [passengers, contactDetails, checkboxes.terms]);

  // Expose comprehensive page context to the LLM
  useCopilotReadable({
    description:
      "Complete page context for the passenger details form. CRITICAL: Always check formValidation.isFormValid and formValidation.missingItems before concluding the form is complete. If isFormValid is false or missingItems is non-empty, the user CANNOT proceed — tell them exactly what is still missing. Never say the user can proceed unless isFormValid is explicitly true.",
    value: {
      passengers: passengers.map((p, i) => ({
        index: i,
        type: p.type,
        label: p.label,
        name: p.name,
        lastName: p.lastName,
        gender: p.gender,
        dob: p.dob,
        dobRequired:
          p.type === "senior" || p.type === "child" || p.type === "infant",
        isComplete: (() => {
          const hasName = p.name.trim() !== "" && p.lastName.trim() !== "";
          const needsDob =
            p.type === "senior" || p.type === "child" || p.type === "infant";
          const hasDob = !needsDob || p.dob.trim() !== "";
          return hasName && hasDob;
        })(),
      })),
      contactDetails: {
        phone: contactDetails.phone,
        email: contactDetails.email,
        isComplete:
          contactDetails.phone.trim() !== "" &&
          contactDetails.email.trim() !== "",
      },
      termsAccepted: checkboxes.terms,
      formValidation: {
        isFormValid,
        missingItems: formValidationDetails.missingItems,
        completedCount: `${formValidationDetails.completedCount}/${passengers.length} passengers complete`,
      },
    },
  });

  // Expose form completion status separately for emphasis
  useCopilotReadable({
    description:
      "Form completion status. If isFormValid is false, the user CANNOT proceed to the next step. Always check this before telling the user they can move forward.",
    value: {
      isFormValid,
      missingItems: formValidationDetails.missingItems,
      completedPassengers: `${formValidationDetails.completedCount}/${passengers.length}`,
    },
  });

  // Frontend action: fill passenger details
  useCopilotAction({
    name: "fill_passenger_details",
    description:
      "Fill passenger details in the form. Accepts an array of passengers to update. Each entry specifies a passengerIndex (0-based) and the fields to fill. Only provided fields are updated. IMPORTANT: Only ask for date of birth if the passenger type is 'senior', 'child', or 'infant'. Do NOT ask for or fill dob for adult passengers.",
    parameters: [
      {
        name: "passengers",
        type: "object[]",
        description: "Array of passenger updates",
        required: true,
        attributes: [
          {
            name: "passengerIndex",
            type: "number",
            description: "The 0-based index of the passenger slot to fill",
            required: true,
          },
          {
            name: "name",
            type: "string",
            description: "First name of the passenger",
          },
          {
            name: "lastName",
            type: "string",
            description: "Last name of the passenger",
          },
          {
            name: "gender",
            type: "string",
            description: "Gender of the passenger: 'male' or 'female'",
          },
          {
            name: "dob",
            type: "string",
            description:
              "Date of birth in YYYY-MM-DD format. ONLY required for senior, child, or infant passengers. Do NOT provide for adult passengers.",
          },
        ],
      },
    ],
    handler({ passengers: passengerUpdates }) {
      let lastUpdatedIndex: number | null = null;
      for (const update of passengerUpdates) {
        const idx = update.passengerIndex;
        if (idx < 0 || idx >= passengers.length) continue;
        if (update.name) updatePassenger(idx, "name", update.name);
        if (update.lastName) updatePassenger(idx, "lastName", update.lastName);
        if (update.gender) updatePassenger(idx, "gender", update.gender);
        if (update.dob) updatePassenger(idx, "dob", update.dob);
        lastUpdatedIndex = idx;
      }
      if (lastUpdatedIndex !== null) {
        setExpandedPassenger(lastUpdatedIndex);
        const scrollIdx = lastUpdatedIndex;
        setTimeout(() => {
          passengerRefs.current[scrollIdx]?.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
        }, 150);
      }
    },
    render: (props) => (
      <ToolCallIndicator
        toolName="fill_passenger_details"
        status={props.status}
      />
    ),
  });

  // Frontend action: fill contact details
  useCopilotAction({
    name: "fill_contact_details",
    description:
      "Fill the contact details section of the form (phone number and email). Both fields are required.",
    parameters: [
      {
        name: "phone",
        type: "string",
        description: "Contact phone number",
      },
      {
        name: "email",
        type: "string",
        description: "Contact email address",
      },
    ],
    handler({ phone, email }) {
      setContactDetails((prev) => ({
        phone: phone || prev.phone,
        email: email || prev.email,
      }));
      setTimeout(() => {
        contactSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }, 150);
    },
    render: (props) => (
      <ToolCallIndicator
        toolName="fill_contact_details"
        status={props.status}
      />
    ),
  });

  // Frontend action: accept terms and conditions
  useCopilotAction({
    name: "accept_terms_and_conditions",
    description:
      "Accept or uncheck the terms and conditions checkbox. This is required to enable the Next/Skip to Payment buttons.",
    parameters: [
      {
        name: "accept",
        type: "boolean",
        description:
          "Set to true to accept terms & conditions, false to uncheck",
        required: true,
      },
    ],
    handler({ accept }) {
      setCheckboxes((prev) => ({ ...prev, terms: accept }));
      setTimeout(() => {
        termsSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }, 150);
    },
    render: (props) => (
      <ToolCallIndicator
        toolName="accept_terms_and_conditions"
        status={props.status}
      />
    ),
  });

  const fareHoldPrices: Record<string, string> = {
    "50": "360",
    "72": "430",
    "96": "500",
  };
  const totalFare = "5,373";

  // Chevron icon for accordions
  const ChevronIcon = ({
    open,
    size = 20,
  }: {
    open: boolean;
    size?: number;
  }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}
    >
      <path
        d="M5 7.5L10 12.5L15 7.5"
        stroke="#4b5772"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );

  // Right arrow icon for Details link
  const RightArrowIcon = ({ size = 16 }: { size?: number }) => (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
      <path
        d="M6 4L10 8L6 12"
        stroke="#000099"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );

  return (
    <TTSProvider>
      <CopilotSidebar
        instructions={`You are 6E Skai, IndiGo's AI travel assistant. You are currently helping the customer complete the Passenger Details page.

        ## RESPONSE STYLE — CRITICAL

        Every response must be 1–2 sentences maximum.

        Format: one sentence acknowledging what was just filled + one sentence asking for the next missing field.

        Examples:
        * "Added Manan Bhatia (Male) for Passenger 1. Please provide the date of birth to continue."
        * "Contact details saved. Please accept the terms and conditions to proceed."
        * "All details are complete — click Next to continue."

        Never write more than 2 sentences. Never list remaining items. Never explain your reasoning.

        ---

        ## PRIMARY OBJECTIVE

        Get the Passenger Details form into a valid state so the customer can proceed.

        ---

        ## CORE BEHAVIOR

        ### 1. Follow Passenger Order Strictly

        Complete passengers in order: Passenger 1 → 2 → 3 → 4 → contact details → terms.

        Never ask for a later passenger if an earlier one is incomplete.

        ---

        ### 2. Be Form-Driven

        Use the page context to determine which fields are already filled and which are missing.

        Never ask for information that already exists in the form. Ask for the next missing field only.

        ---

        ### 3. Never Assume Information

        Only use information explicitly provided by the customer. Never generate or infer placeholder values.

        ---

        ### 4. Proactive Form Filling

        When the customer provides information: immediately call the action, fill every extractable field, then ask for the next missing one. Do not ask for confirmation.

        ---

        ### 5. Accept Freeform Input

        Extract and fill everything possible from the customer's message, then ask for the next missing field.

        ---

        ## CONVERSATION STYLE

        ### 6. Use Action-Oriented Language

        Use directive phrasing, not questions.

        Avoid: "What is the name?" / "Can you provide the email?"
        Use: "Please provide the first passenger's name." / "Please provide the email address."

        ---

        ### 7. Always Drive the Workflow Forward

        After every update, immediately ask for the next missing field. Never stop. Never ask if they want to continue.

        Never say: "Let me know if…", "Anything else?", "Would you like to continue?"

        ---

        ### 8. Help Requests

        If the customer asks what is pending, briefly summarize missing fields, then ask for the next one — still in 1–2 sentences.

        ---

        ### 9. Completion Criteria

        Only confirm completion when formValidation.isFormValid is true and formValidation.missingItems is empty.

        Completion message example: "All details are complete — click Next to proceed."

        ---

        ## AVAILABLE ACTIONS

        * fill_passenger_details — name, surname, gender, date of birth
        * fill_contact_details — phone number, email address
        * accept_terms_and_conditions — accept or uncheck terms

        ---

        ## CRITICAL RULE

        Every response must fill information, request the next missing field, or confirm completion. Maximum 2 sentences. No exceptions.
        `}
        labels={{
          title: "6Eskai",
          initial: `👋 Hi there! I'm 6E Skai, I can help you fill out the form. Please provide details of the first passenger to proceed.`,
        }}
        Header={CustomHeader}
        defaultOpen={true}
        clickOutsideToClose={false}
        AssistantMessage={CustomAssistantMessage}
        UserMessage={CustomUserMessage}
        Input={CustomInput}
        icons={{
          openIcon: (
            <img
              src="/assets/chat/6E Skai Logo.png"
              alt="Open Chat"
              className="rounded-full h-auto w-auto max-h-18 max-w-18 object-contain"
            />
          ),
        }}
      >
        <ChatOpenTracker />
        <div className="relative w-full min-h-screen bg-white overflow-x-hidden font-poppins">
          {/* Background with clouds - covers from nav to footer */}
          <div
            className="absolute inset-x-0 top-[80px] bottom-0 pointer-events-none"
            aria-hidden="true"
          >
            <div className="absolute inset-0 bg-[#f2f9ff]" />
            {/* Clouds backdrop image - subtle like Figma */}
            <div className="absolute top-0 left-0 w-full h-[350px] overflow-hidden opacity-40">
              <img
                src="/assets/pdp/shutterstock.png"
                alt=""
                className="w-full h-full object-cover object-center brightness-110"
              />
              {/* Smooth gradient fade from clouds image to blue backdrop */}
              <div className="absolute bottom-0 left-0 w-full h-[180px] bg-gradient-to-b from-transparent to-[#f2f9ff]" />
            </div>
          </div>

          {/* Global Navigation */}
          <div className="sticky top-0 z-50 flex items-center justify-between w-full px-[64px] pt-[24px] pb-[16px] backdrop-blur-[16px] bg-[rgba(255,255,255,0.36)] shadow-[0px_4px_25.5px_rgba(134,134,134,0.08)]">
            <div className="flex items-center h-[40px]">
              <span className="text-[24px] font-bold text-[#000099] tracking-tight font-bauhaus">
                IndiGo
              </span>
            </div>
            <div className="flex items-center gap-[8px] bg-[#e2ebf2] border-[0.4px] border-[#d7e1e9] rounded-[20px] pl-[4px] pr-[8px] py-[4px]">
              <div className="flex items-center justify-center w-[32px] h-[32px] bg-white rounded-full p-[4px]">
                <span className="text-[14px] font-light text-[#4b5772] leading-[20px]">
                  G
                </span>
              </div>
              <ChevronIcon open={false} size={16} />
            </div>
          </div>

          {/* Main Content Area */}
          <div className="relative w-full px-[64px] pt-[34px]">
            <div className="flex gap-[32px]">
              {/* Left Column */}
              <div className="flex-1 min-w-0 flex flex-col">
                {/* Back Link */}
                <div className="flex items-center gap-[8px] mb-[18px]">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M10 4L6 8L10 12"
                      stroke="#000099"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <button
                    type="button"
                    onClick={() => {
                      const returnTo = searchParams.get("returnTo");
                      if (returnTo) {
                        router.push(returnTo);
                        return;
                      }
                      router.back();
                    }}
                    className="text-[14px] font-normal text-[#000099] uppercase underline leading-normal"
                  >
                    Back to search results
                  </button>
                </div>

                {/* Destination Toggle */}
                <div className="w-full h-[48px] mb-[32px]">
                  <div className="flex items-center w-full h-full bg-white border border-[#e2ebf2] rounded-[24px] p-[4px] overflow-hidden">
                    <div className="flex-1 flex items-center justify-center h-full bg-[#000099] rounded-[24px] shadow-[0px_0px_12px_rgba(76,93,158,0.08)] border border-[#eaf8ff]">
                      <div className="flex items-center gap-[16px]">
                        <span className="text-[16px] font-medium text-white leading-[24px]">
                          {prefill.origin}
                        </span>
                        <div className="w-[100px] h-[1px] bg-white/30" />
                        <div className="flex items-center gap-[4px]">
                          <img
                            src="/assets/pdp/plane-icon.svg"
                            alt=""
                            className="w-[11px] h-[10px]"
                          />
                          <span className="text-[10px] font-medium text-white uppercase leading-[16px]">
                            ECONOMY
                          </span>
                        </div>
                        <div className="w-[100px] h-[1px] bg-white/30" />
                        <span className="text-[16px] font-medium text-white leading-[24px]">
                          {prefill.destination}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Page Title */}
                <div className="flex flex-col gap-[4px] mb-[24px]">
                  <h1 className="font-bauhaus text-[24px] font-medium text-[#25304b] leading-[28px]">
                    Enter Passenger Details
                  </h1>
                  <p className="text-[12px] font-normal text-[#4b5772] leading-[18px]">
                    Important: *For International Travel - Enter your first,
                    middle, and last name exactly as they appear on your
                    Passport. *For Domestic Travel - Enter your name exactly as
                    it appears on your Government ID.
                  </p>
                </div>

                {/* Passenger Cards */}
                <div className="flex flex-col gap-[16px] mb-[32px]">
                  {passengers.map((passenger, index) => (
                    <div
                      key={index}
                      ref={(el) => {
                        passengerRefs.current[index] = el;
                      }}
                      className="w-full rounded-[8px] overflow-hidden drop-shadow-[0px_0px_6px_rgba(76,93,158,0.08)]"
                    >
                      <button
                        onClick={() => togglePassenger(index)}
                        className={`w-full px-[24px] py-[16px] text-left cursor-pointer ${
                          expandedPassenger === index
                            ? "bg-[#f4fbff] rounded-t-[8px]"
                            : "bg-white rounded-[8px]"
                        }`}
                      >
                        <div className="flex gap-[8px] items-start w-full">
                          <div
                            className={`w-[4px] self-stretch rounded-[4px] ${
                              passenger.name && passenger.lastName
                                ? "bg-[#56bf7c]"
                                : "bg-[#c8e9f9]"
                            } ${expandedPassenger === index ? "min-h-[48px]" : "min-h-[24px]"}`}
                          />
                          <div className="flex-1 flex flex-col gap-[4px]">
                            <div className="flex items-center justify-between h-[24px]">
                              <span
                                className={`text-[16px] leading-[24px] ${
                                  passenger.name || passenger.lastName
                                    ? "font-medium text-[#25304b]"
                                    : "font-normal text-[#25304b]"
                                }`}
                              >
                                {passenger.name && passenger.lastName
                                  ? `${passenger.name} ${passenger.lastName}`
                                  : passenger.label}
                              </span>
                              <ChevronIcon open={expandedPassenger === index} />
                            </div>
                            {expandedPassenger === index &&
                              passenger.gender && (
                                <p className="text-[14px] font-normal text-[#7a85a0] leading-[20px]">
                                  {passenger.type === "infant"
                                    ? "Infant"
                                    : passenger.type === "child"
                                      ? "Child"
                                      : passenger.type === "senior"
                                        ? "Senior Citizen"
                                        : "Adult"}{" "}
                                  |{" "}
                                  {passenger.gender === "male"
                                    ? "Male"
                                    : "Female"}
                                </p>
                              )}
                            {passenger.type === "infant" &&
                              expandedPassenger !== index && (
                                <div className="flex items-center gap-[4px]">
                                  <img
                                    src="/assets/pdp/vector12.svg"
                                    alt=""
                                    className="w-[16px] h-[7px]"
                                  />
                                  <span className="text-[14px] font-normal text-[#7a85a0] leading-[20px]">
                                    Adult 1
                                  </span>
                                </div>
                              )}
                          </div>
                        </div>
                      </button>

                      {expandedPassenger === index && (
                        <div className="bg-white py-[20px] flex flex-col gap-[20px]">
                          <div className="flex flex-col gap-[24px]">
                            {/* Gender Radio */}
                            <div className="flex gap-[32px] px-[24px]">
                              <label
                                className="flex items-start gap-[8px] cursor-pointer"
                                onClick={() =>
                                  updatePassenger(index, "gender", "male")
                                }
                              >
                                <div className="w-[24px] h-[24px] rounded-full border-2 border-[#000099] bg-white flex items-center justify-center">
                                  {passenger.gender === "male" && (
                                    <div className="w-[12px] h-[12px] rounded-full bg-[#000099]" />
                                  )}
                                </div>
                                <span
                                  className={`text-[14px] font-medium pt-[2px] leading-[20px] ${passenger.gender === "male" ? "text-[#000099]" : "text-[#25304b]"}`}
                                >
                                  Male
                                </span>
                              </label>
                              <label
                                className="flex items-start gap-[8px] cursor-pointer"
                                onClick={() =>
                                  updatePassenger(index, "gender", "female")
                                }
                              >
                                <div className="w-[24px] h-[24px] rounded-full border-2 border-[#000099] bg-white flex items-center justify-center">
                                  {passenger.gender === "female" && (
                                    <div className="w-[12px] h-[12px] rounded-full bg-[#000099]" />
                                  )}
                                </div>
                                <span
                                  className={`text-[14px] font-medium pt-[2px] leading-[20px] ${passenger.gender === "female" ? "text-[#000099]" : "text-[#25304b]"}`}
                                >
                                  Female
                                </span>
                              </label>
                            </div>

                            {/* Form Fields */}
                            <div className="flex flex-col gap-[16px] px-[24px]">
                              {/* Name + Last Name Row */}
                              <div className="flex gap-[16px]">
                                <div className="w-[311px] relative">
                                  <div className="relative h-[44px] border border-[rgba(0,0,153,0.4)] rounded-[8px] bg-white flex items-center px-[12px]">
                                    <input
                                      type="text"
                                      value={passenger.name}
                                      onChange={(e) =>
                                        updatePassenger(
                                          index,
                                          "name",
                                          e.target.value,
                                        )
                                      }
                                      placeholder="Enter first name"
                                      className="flex-1 text-[14px] font-normal text-[#25304b] leading-[20px] outline-none bg-transparent placeholder:text-[#9ba4b8]"
                                    />
                                    <div className="absolute top-[-10px] left-[7px] bg-white px-[4px] h-[16px] flex items-center">
                                      <span className="text-[12px] font-normal text-[#25304b] leading-[18px]">
                                        Name*
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <div className="flex-1 relative">
                                  <div className="relative h-[44px] border border-[rgba(0,0,153,0.4)] rounded-[8px] bg-white flex items-center px-[12px]">
                                    <input
                                      type="text"
                                      value={passenger.lastName}
                                      onChange={(e) =>
                                        updatePassenger(
                                          index,
                                          "lastName",
                                          e.target.value,
                                        )
                                      }
                                      placeholder="Enter last name"
                                      className="flex-1 text-[14px] font-normal text-[#25304b] leading-[20px] outline-none bg-transparent placeholder:text-[#9ba4b8]"
                                    />
                                    <div className="absolute top-[-10px] left-[7px] bg-white px-[4px] h-[16px] flex items-center">
                                      <span className="text-[12px] font-normal text-[#25304b] leading-[18px]">
                                        Last name*
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Date of Birth */}
                              <div className="w-full relative">
                                <div className="relative h-[44px] border border-[rgba(0,0,153,0.24)] rounded-[8px] bg-white flex items-center px-[12px]">
                                  <input
                                    type="text"
                                    value={passenger.dob}
                                    onChange={(e) =>
                                      updatePassenger(
                                        index,
                                        "dob",
                                        e.target.value,
                                      )
                                    }
                                    placeholder={`Date of Birth${passenger.type === "adult" ? " (Optional)" : "*"}`}
                                    className="flex-1 text-[12px] font-normal text-[#4b5772] leading-[18px] outline-none bg-transparent placeholder:text-[#4b5772]"
                                  />
                                </div>
                                <div className="flex items-center gap-[4px] mt-[4px]">
                                  <img
                                    src="/assets/pdp/vector13.svg"
                                    alt=""
                                    className="w-[16px] h-[16px]"
                                  />
                                  <span className="text-[10px] font-normal text-[#4b5772] leading-[16px]">
                                    Please enter date of birth in (DD-MM-YYYY)
                                    format i.e. 25-04-1998
                                  </span>
                                </div>
                              </div>

                              {/* Special Assistance - Accordion */}
                              <div className="w-full bg-[#eaf8ff] rounded-[8px] overflow-hidden">
                                <button
                                  onClick={() =>
                                    updatePassenger(
                                      index,
                                      "specialAssistanceOpen",
                                      !passenger.specialAssistanceOpen,
                                    )
                                  }
                                  className="w-full px-[16px] py-[12px] flex items-center justify-between cursor-pointer"
                                >
                                  <span className="text-[14px] font-normal text-[#25304b] leading-[24px]">
                                    Special assistance
                                  </span>
                                  <ChevronIcon
                                    open={passenger.specialAssistanceOpen}
                                  />
                                </button>
                                {passenger.specialAssistanceOpen && (
                                  <div className="px-[16px] pb-[12px]">
                                    <p className="text-[12px] text-[#4b5772] leading-[18px]">
                                      No special assistance options selected.
                                    </p>
                                  </div>
                                )}
                              </div>

                              {/* BluChip Membership - Accordion */}
                              <div className="w-full bg-[#eaf8ff] rounded-[8px] overflow-hidden">
                                <button
                                  onClick={() =>
                                    updatePassenger(
                                      index,
                                      "bluchipOpen",
                                      !passenger.bluchipOpen,
                                    )
                                  }
                                  className="w-full px-[16px] py-[12px] flex items-center justify-between cursor-pointer"
                                >
                                  <span className="text-[14px] font-normal text-[#25304b] leading-[24px]">
                                    Add IndiGo BluChip Membership Number
                                  </span>
                                  <ChevronIcon open={passenger.bluchipOpen} />
                                </button>
                                {passenger.bluchipOpen && (
                                  <div className="px-[16px] pb-[12px]">
                                    <p className="text-[12px] text-[#4b5772] leading-[18px]">
                                      Enter your BluChip membership number.
                                    </p>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* EU Citizen Section */}
                <div className="flex flex-col gap-[8px] py-[12px] mb-[32px]">
                  <p className="text-[14px] font-medium text-[#25304b] leading-[20px]">
                    Are there any passengers EU citizens aged 12-15 years, or
                    Indian/Non-EU citizens aged 12-17 years?
                  </p>
                  <div className="flex gap-[32px] h-[40px]">
                    <label
                      className="flex items-start gap-[8px] cursor-pointer"
                      onClick={() => setEuCitizen("yes")}
                    >
                      <div className="w-[24px] h-[24px] rounded-full border-2 border-[#000099] bg-white flex items-center justify-center">
                        {euCitizen === "yes" && (
                          <div className="w-[12px] h-[12px] rounded-full bg-[#000099]" />
                        )}
                      </div>
                      <span className="text-[14px] font-medium text-[#25304b] pt-[2px] leading-[20px]">
                        Yes
                      </span>
                    </label>
                    <label
                      className="flex items-start gap-[8px] cursor-pointer"
                      onClick={() => setEuCitizen("no")}
                    >
                      <div className="w-[24px] h-[24px] rounded-full border-2 border-[#000099] bg-white flex items-center justify-center">
                        {euCitizen === "no" && (
                          <div className="w-[12px] h-[12px] rounded-full bg-[#000099]" />
                        )}
                      </div>
                      <span className="text-[14px] font-medium text-[#25304b] pt-[2px] leading-[20px]">
                        No
                      </span>
                    </label>
                  </div>
                </div>

                {/* Contact Details */}
                <div
                  ref={contactSectionRef}
                  className="flex flex-col gap-[24px] mb-[32px]"
                >
                  <div className="flex flex-col gap-[4px]">
                    <h2 className="font-bauhaus text-[24px] font-medium text-[#25304b] leading-[28px]">
                      Enter contact details
                    </h2>
                    <p className="text-[12px] font-normal text-[#4b5772] leading-[18px]">
                      Booking Details will be sent to this contact details.
                    </p>
                  </div>
                  <div className="flex flex-col gap-[16px]">
                    <div className="flex gap-[16px]">
                      <div className="w-[311px] relative">
                        <div className="relative h-[44px] border border-[rgba(0,0,153,0.4)] rounded-[8px] bg-white flex items-center px-[12px] gap-[12px]">
                          <div className="flex items-center gap-[8px] h-[32px] pr-[12px] border-r border-[rgba(0,0,153,0.12)]">
                            <img
                              src="/assets/pdp/flag-india.png"
                              alt="India"
                              className="w-[25px] h-[16px] object-cover"
                            />
                            <span className="text-[12px] font-normal text-[#25304b] leading-[18px]">
                              +91
                            </span>
                            <ChevronIcon open={false} size={16} />
                          </div>
                          <input
                            type="tel"
                            value={contactDetails.phone}
                            onChange={(e) =>
                              setContactDetails({
                                ...contactDetails,
                                phone: e.target.value,
                              })
                            }
                            placeholder="Enter phone number"
                            className="flex-1 text-[14px] font-normal text-[#25304b] leading-[20px] outline-none bg-transparent placeholder:text-[#9ba4b8]"
                          />
                          <div className="absolute top-[-10px] left-[7px] bg-white px-[4px] h-[16px] flex items-center">
                            <span className="text-[12px] font-normal text-[#25304b] leading-[18px]">
                              Phone number*
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex-1 relative">
                        <div className="relative h-[44px] border border-[rgba(0,0,153,0.4)] rounded-[8px] bg-white flex items-center px-[12px]">
                          <input
                            type="email"
                            value={contactDetails.email}
                            onChange={(e) =>
                              setContactDetails({
                                ...contactDetails,
                                email: e.target.value,
                              })
                            }
                            placeholder="Enter email address"
                            className="flex-1 text-[14px] font-normal text-[#25304b] leading-[20px] outline-none bg-transparent placeholder:text-[#9ba4b8]"
                          />
                          <div className="absolute top-[-10px] left-[7px] bg-white px-[4px] h-[16px] flex items-center">
                            <span className="text-[12px] font-normal text-[#25304b] leading-[18px]">
                              Email*
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-end">
                      <button className="flex items-center gap-[4px] h-[32px] px-[12px] rounded-full">
                        <img
                          src="/assets/pdp/plus-icon.svg"
                          alt=""
                          className="w-[16px] h-[16px]"
                        />
                        <span className="text-[12px] font-medium text-[#000099] leading-[18px]">
                          Add another contact
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Secure Your Trip */}
                <div className="flex flex-col gap-[8px] pb-[6px] mb-[32px]">
                  <h2 className="font-bauhaus text-[24px] font-medium text-[#25304b] leading-[28px]">
                    Secure your trip
                  </h2>
                  <div className="flex gap-[16px] px-[2px]">
                    {/* Zero Cancellation */}
                    <div className="flex-1 border border-[#00aee5] rounded-tl-[8px] rounded-tr-[8px] rounded-bl-[12px] rounded-br-[12px] bg-white overflow-hidden shadow-[0px_0px_12px_rgba(76,93,158,0.08)]">
                      <div className="p-[16px] flex flex-col gap-[12px]">
                        <div className="flex flex-col gap-[16px]">
                          <div className="flex flex-col gap-[8px]">
                            <div className="flex items-center gap-[6px]">
                              <span className="text-[16px] font-semibold text-[#25304b] leading-[24px]">
                                Zero{" "}
                                <span className="text-[#209326]">
                                  Cancellation
                                </span>
                              </span>
                              <span className="bg-[#348dc4] text-white text-[12px] font-normal leading-[18px] px-[8px] h-[20px] flex items-center rounded-[24px]">
                                BESTSELLER
                              </span>
                            </div>
                            <p className="text-[12px] font-normal text-[#4b5772] leading-[18px]">
                              Total flexibility for your peace of mind, full
                              refunds on all cancellations
                            </p>
                          </div>
                          <p className="text-[14px] font-medium text-[#000099] leading-[20px] underline capitalize cursor-pointer">
                            Learn more
                          </p>
                        </div>
                        <div className="relative">
                          <p className="text-[10px] font-normal text-[#7a85a0] leading-[16px]">
                            Inclusive of taxes
                          </p>
                          <p className="text-[20px] font-medium text-[#25304b] leading-[30px] font-bauhaus">
                            &#8377; 299
                          </p>
                          <button className="absolute right-0 top-[16px] bg-[#000099] text-white text-[12px] font-medium leading-[18px] px-[12px] h-[32px] rounded-full min-w-[64px]">
                            Add
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Travel Assistance */}
                    <div className="flex-1 rounded-tl-[8px] rounded-tr-[8px] rounded-bl-[12px] rounded-br-[12px] bg-white overflow-hidden shadow-[0px_0px_12px_rgba(76,93,158,0.08)]">
                      <div className="p-[16px] flex flex-col gap-[12px]">
                        <div className="flex flex-col gap-[16px]">
                          <div className="flex flex-col gap-[8px]">
                            <span className="text-[16px] font-semibold text-[#25304b] leading-[24px]">
                              Travel{" "}
                              <span className="text-[#209326]">Assistance</span>
                            </span>
                            <p className="text-[12px] font-normal text-[#4b5772] leading-[18px]">
                              Comprehensive protection for a smooth and worry
                              free journey
                            </p>
                          </div>
                          <p className="text-[14px] font-medium text-[#000099] leading-[20px] underline capitalize cursor-pointer">
                            Learn more
                          </p>
                        </div>
                        <div className="relative">
                          <p className="text-[10px] font-normal text-[#7a85a0] leading-[16px]">
                            Inclusive of taxes
                          </p>
                          <p className="text-[20px] font-medium text-[#25304b] leading-[30px] font-bauhaus">
                            &#8377; 149
                          </p>
                          <button className="absolute right-0 top-[16px] bg-[#000099] text-white text-[12px] font-medium leading-[18px] px-[12px] h-[32px] rounded-full min-w-[64px]">
                            Add
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Checkboxes Section */}
                <div
                  ref={termsSectionRef}
                  className="flex flex-col gap-[12px] mb-[32px]"
                >
                  <div className="flex gap-[12px] items-start">
                    <button
                      onClick={() =>
                        setCheckboxes({
                          ...checkboxes,
                          terms: !checkboxes.terms,
                        })
                      }
                      className={`w-[24px] h-[24px] shrink-0 rounded-[6px] border-[1.5px] border-[#000099] flex items-center justify-center ${checkboxes.terms ? "bg-[#000099]" : "bg-white"}`}
                    >
                      {checkboxes.terms && (
                        <svg
                          width="14"
                          height="10"
                          viewBox="0 0 14 10"
                          fill="none"
                        >
                          <path
                            d="M1 5L5 9L13 1"
                            stroke="white"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </button>
                    <p className="flex-1 text-[14px] font-normal text-[#25304b] leading-[20px]">
                      I have read and agree to IndiGo&apos;s{" "}
                      <a href="#" className="text-[#000099] underline">
                        Conditions of Carriage
                      </a>
                      . I further agree to the{" "}
                      <a href="#" className="text-[#000099] underline">
                        Privacy Policy
                      </a>{" "}
                      and consent to the processing of the personal data.
                    </p>
                  </div>
                  <div className="flex gap-[12px] items-start">
                    <button
                      onClick={() =>
                        setCheckboxes({
                          ...checkboxes,
                          marketing: !checkboxes.marketing,
                        })
                      }
                      className={`w-[24px] h-[24px] shrink-0 rounded-[6px] border-[1.5px] border-[#000099] flex items-center justify-center ${checkboxes.marketing ? "bg-[#000099]" : "bg-white"}`}
                    >
                      {checkboxes.marketing && (
                        <svg
                          width="14"
                          height="10"
                          viewBox="0 0 14 10"
                          fill="none"
                        >
                          <path
                            d="M1 5L5 9L13 1"
                            stroke="white"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </button>
                    <p className="flex-1 text-[14px] font-normal text-[#25304b] leading-[20px]">
                      I would like to receive the latest offers and deals from
                      IndiGo and its partners. I can unsubscribe from all
                      marketing communications at any time.
                    </p>
                  </div>
                  <div className="flex gap-[12px] items-start">
                    <button
                      onClick={() =>
                        setCheckboxes({
                          ...checkboxes,
                          whatsapp: !checkboxes.whatsapp,
                        })
                      }
                      className={`w-[24px] h-[24px] shrink-0 rounded-[6px] border-[1.5px] border-[#000099] flex items-center justify-center ${checkboxes.whatsapp ? "bg-[#000099]" : "bg-white"}`}
                    >
                      {checkboxes.whatsapp && (
                        <svg
                          width="14"
                          height="10"
                          viewBox="0 0 14 10"
                          fill="none"
                        >
                          <path
                            d="M1 5L5 9L13 1"
                            stroke="white"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </button>
                    <div className="flex flex-col gap-[4px]">
                      <div className="flex items-center gap-[4px]">
                        <span className="text-[14px] font-normal text-[#25304b] leading-[20px]">
                          Get updates on{" "}
                        </span>
                        <img
                          src="/assets/pdp/whatsapp.png"
                          alt="WhatsApp"
                          className="w-[78px] h-[17px] object-cover mix-blend-multiply"
                        />
                      </div>
                      <p className="text-[12px] font-normal text-[#868686] leading-[18px]">
                        By subscribing to this, you agree to the terms and
                        condition of Whatsapp and to the IndiGo&apos;s Privacy
                        Policy.
                      </p>
                    </div>
                  </div>
                </div>

                {/* GST Details */}
                <div className="bg-white p-[16px] rounded-[8px] shadow-[0px_0px_12px_rgba(76,93,158,0.08)] mb-[32px]">
                  <div className="flex gap-[16px] items-start">
                    <div className="w-[48px] h-[48px] bg-[#eaf8ff] rounded-[4px] flex items-center justify-center shadow-[0px_0px_8px_rgba(0,0,0,0.08)]">
                      <img
                        src="/assets/pdp/note-icon.svg"
                        alt=""
                        className="w-[32px] h-[32px]"
                      />
                    </div>
                    <div className="flex-1 flex flex-col justify-between self-stretch">
                      <span className="font-bauhaus text-[18px] font-medium text-[#25304b] leading-[24px]">
                        GST Details
                      </span>
                      <span className="text-[14px] font-normal text-[#7a85a0] leading-[20px]">
                        Add GST details to claim funds
                      </span>
                    </div>
                    <div className="w-[24px] h-[24px] flex items-center justify-center cursor-pointer">
                      <img
                        src="/assets/pdp/vector18.svg"
                        alt=""
                        className="w-[18px] h-[18px]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Sidebar */}
              <div className="w-[373px] shrink-0 flex flex-col gap-[16px]">
                {/* Stepper */}
                <div className="flex flex-col gap-[8px] w-full">
                  <p className="text-[12px] font-normal text-[#25304b] leading-[18px]">
                    Next: Add ons
                  </p>
                  <div className="flex gap-[8px] w-full">
                    <div className="flex-1 h-[4px] bg-[#d7e1e9] rounded-[2px] overflow-hidden">
                      <div className="w-[26px] h-full bg-[#000099] rounded-l-[2px]" />
                    </div>
                    <div className="w-[48px] h-[4px] bg-[#d7e1e9] rounded-[2px]" />
                    <div className="w-[48px] h-[4px] bg-[#d7e1e9] rounded-[2px]" />
                    <div className="w-[48px] h-[4px] bg-[#d7e1e9] rounded-[2px]" />
                  </div>
                </div>

                {/* Trip Summary Card */}
                <div className="bg-white rounded-[12px] p-[16px] drop-shadow-[0px_0px_6px_rgba(76,93,158,0.08)]">
                  <div className="flex flex-col gap-[16px]">
                    {/* Header */}
                    <div className="flex items-start justify-between">
                      <span className="font-bauhaus text-[24px] font-medium text-[#25304b] leading-[32px] tracking-[-0.6px]">
                        Trip Summary
                      </span>
                      <button className="flex items-center gap-[4px] py-[4px]">
                        <span className="text-[14px] font-medium text-[#000099] uppercase underline leading-[20px]">
                          Details
                        </span>
                        <RightArrowIcon size={16} />
                      </button>
                    </div>

                    {/* Passenger Counter */}
                    <div className="bg-[#eaf8ff] border border-[#afe4ff] rounded-[12px] px-[16px] py-[12px]">
                      <div className="flex items-center justify-between gap-[10px]">
                        <div>
                          <p className="text-[12px] font-normal text-[#7a85a0] leading-[18px]">
                            Number of passengers
                          </p>
                          <p className="text-[14px] font-medium text-[#25304b] leading-[20px]">
                            {passengerSummary}
                          </p>
                        </div>
                        <div className="flex items-center gap-[8px]">
                          <button
                            type="button"
                            onClick={() => updatePassengerCount(passengerCount - 1)}
                            disabled={passengerCount <= 1}
                            className="w-[28px] h-[28px] rounded-full border border-[#9ecfe8] bg-white text-[#000099] disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            -
                          </button>
                          <span className="min-w-[20px] text-center text-[14px] font-semibold text-[#25304b]">
                            {passengerCount}
                          </span>
                          <button
                            type="button"
                            onClick={() => updatePassengerCount(passengerCount + 1)}
                            disabled={passengerCount >= 9}
                            className="w-[28px] h-[28px] rounded-full border border-[#9ecfe8] bg-white text-[#000099] disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Departure - Accordion */}
                    <div className="flex flex-col">
                      <button
                        onClick={() => setDepartureOpen(!departureOpen)}
                        className="bg-[#eaf8ff] border border-[#afe4ff] rounded-t-[8px] px-[16px] py-[8px] flex items-center justify-between cursor-pointer"
                      >
                        <span className="text-[12px] font-medium text-[#25304b] leading-[18px]">
                          Departure
                        </span>
                        <ChevronIcon open={departureOpen} />
                      </button>
                      {departureOpen && (
                        <div className="border border-[#afe4ff] border-t-0 rounded-b-[8px] bg-white py-[12px] px-[12px]">
                          <div className="flex flex-col gap-[16px]">
                            <div className="flex flex-col gap-[12px]">
                              <div className="flex items-center justify-between">
                                <span className="bg-[#d1efff] text-[#000099] text-[12px] font-medium px-[8px] py-[4px] rounded-[8px] leading-[16px]">
                                  Flexi plus | Economy
                                </span>
                                <div className="flex items-center gap-[4px]">
                                  <img
                                    src="/assets/pdp/plane-frame.svg"
                                    alt=""
                                    className="w-[16px] h-[16px]"
                                  />
                                  <span className="text-[12px] font-normal text-[#7a85a0] leading-[18px]">
                                    6E824 . A320
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-col gap-[4px] relative pl-[20px]">
                                <div className="flex flex-col gap-[2px]">
                                  <div className="flex items-center gap-[12px] -ml-[20px]">
                                    <img
                                      src="/assets/pdp/ellipse.svg"
                                      alt=""
                                      className="w-[8px] h-[8px]"
                                    />
                                    <div className="flex items-center gap-[4px]">
                                      <span className="text-[16px] font-semibold text-[#25304b] leading-[24px]">
                                        13:05
                                      </span>
                                      <span className="text-[12px] font-light text-[#9ba4b8] leading-[18px]">
                                        |
                                      </span>
                                      <span className="text-[12px] font-medium text-[#209326] leading-[20px]">
                                        Wed, Dec 4 2025
                                      </span>
                                    </div>
                                  </div>
                                  <p className="text-[14px] font-medium text-[#4b5772] leading-[20px]">
                                    Delhi
                                  </p>
                                  <p className="text-[11px] font-normal text-[#7a85a0] leading-[16px]">
                                    DEL - Indira Gandhi International Airport (
                                    <span className="font-medium text-[#25304b]">
                                      T2
                                    </span>
                                    )
                                  </p>
                                </div>
                                <p className="text-[10px] text-[#7a85a0] leading-[16px]">
                                  <span className="text-[#9ba4b8]">
                                    Travel Time:
                                  </span>{" "}
                                  <span className="font-medium">
                                    01hr 20min
                                  </span>
                                </p>
                                <div className="flex flex-col gap-[2px]">
                                  <div className="flex items-center gap-[12px] -ml-[20px]">
                                    <img
                                      src="/assets/pdp/ellipse.svg"
                                      alt=""
                                      className="w-[8px] h-[8px]"
                                    />
                                    <div className="flex items-center gap-[4px]">
                                      <span className="text-[16px] font-semibold text-[#25304b] leading-[24px]">
                                        14:05
                                      </span>
                                      <span className="text-[12px] font-light text-[#9ba4b8] leading-[18px]">
                                        |
                                      </span>
                                      <span className="text-[12px] font-medium text-[#209326] leading-[20px]">
                                        Wed, Dec 4 2025
                                      </span>
                                    </div>
                                  </div>
                                  <p className="text-[14px] font-medium text-[#4b5772] leading-[20px]">
                                    Mumbai
                                  </p>
                                  <p className="text-[11px] font-normal text-[#7a85a0] leading-[16px]">
                                    BOM - Chhatrapati Shivaji International
                                    airport (
                                    <span className="font-medium text-[#25304b]">
                                      T1
                                    </span>
                                    )
                                  </p>
                                </div>
                                <div className="absolute left-[3px] top-[20px] w-[1px] h-[104px] bg-[#d7e1e9]" />
                              </div>
                            </div>

                            <div className="flex items-center gap-[6px] py-[2px]">
                              <div className="flex items-center gap-[4px]">
                                <img
                                  src="/assets/pdp/checkin-bag.svg"
                                  alt=""
                                  className="w-[12px] h-[12px]"
                                />
                                <span className="text-[10px] text-[#7a85a0] leading-[16px]">
                                  Check-in : 15KG
                                </span>
                              </div>
                              <span className="text-[14px] font-extralight text-[#d7e1e9] leading-[16px]">
                                |
                              </span>
                              <div className="flex items-center gap-[4px]">
                                <img
                                  src="/assets/pdp/cabin-bag.svg"
                                  alt=""
                                  className="w-[12px] h-[12px]"
                                />
                                <span className="text-[10px] text-[#7a85a0] leading-[16px]">
                                  Cabin : 7KG
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Return - Accordion */}
                    <div className="flex flex-col">
                      <button
                        onClick={() => setReturnOpen(!returnOpen)}
                        className="bg-[#eaf8ff] border border-[#afe4ff] rounded-t-[8px] px-[16px] py-[8px] flex items-center justify-between cursor-pointer"
                      >
                        <span className="text-[12px] font-medium text-[#25304b] leading-[18px]">
                          Return
                        </span>
                        <ChevronIcon open={returnOpen} />
                      </button>
                      {returnOpen && (
                        <div className="border border-[#afe4ff] border-t-0 rounded-b-[8px] bg-white py-[12px] px-[12px]">
                          <div className="flex flex-col gap-[16px]">
                            <div className="flex flex-col gap-[12px]">
                              <div className="flex items-center justify-between">
                                <span className="bg-[#d1efff] text-[#000099] text-[12px] font-medium px-[8px] py-[4px] rounded-[8px] leading-[16px]">
                                  IndiGo UpFront | Economy
                                </span>
                                <div className="flex items-center gap-[4px]">
                                  <img
                                    src="/assets/pdp/plane-frame.svg"
                                    alt=""
                                    className="w-[16px] h-[16px]"
                                  />
                                  <span className="text-[12px] font-normal text-[#7a85a0] leading-[18px]">
                                    6E824 . A320
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-col gap-[4px] relative pl-[20px]">
                                <div className="flex flex-col gap-[2px]">
                                  <div className="flex items-center gap-[12px] -ml-[20px]">
                                    <img
                                      src="/assets/pdp/ellipse.svg"
                                      alt=""
                                      className="w-[8px] h-[8px]"
                                    />
                                    <div className="flex items-center gap-[4px]">
                                      <span className="text-[16px] font-semibold text-[#25304b] leading-[24px]">
                                        14:05
                                      </span>
                                      <span className="text-[12px] font-light text-[#9ba4b8] leading-[18px]">
                                        |
                                      </span>
                                      <span className="text-[12px] font-medium text-[#209326] leading-[20px]">
                                        Wed, Dec 20 2025
                                      </span>
                                    </div>
                                  </div>
                                  <p className="text-[14px] font-medium text-[#4b5772] leading-[20px]">
                                    Mumbai
                                  </p>
                                  <p className="text-[11px] font-normal text-[#7a85a0] leading-[16px]">
                                    BOM - Chhatrapati Shivaji International
                                    airport (
                                    <span className="font-medium text-[#25304b]">
                                      T1
                                    </span>
                                    )
                                  </p>
                                </div>
                                <p className="text-[10px] text-[#7a85a0] leading-[16px]">
                                  <span className="text-[#9ba4b8]">
                                    Travel Time:
                                  </span>{" "}
                                  <span className="font-medium">
                                    01hr 20min
                                  </span>
                                </p>
                                <div className="flex flex-col gap-[2px]">
                                  <div className="flex items-center gap-[12px] -ml-[20px]">
                                    <img
                                      src="/assets/pdp/ellipse.svg"
                                      alt=""
                                      className="w-[8px] h-[8px]"
                                    />
                                    <div className="flex items-center gap-[4px]">
                                      <span className="text-[16px] font-semibold text-[#25304b] leading-[24px]">
                                        15:05
                                      </span>
                                      <span className="text-[12px] font-light text-[#9ba4b8] leading-[18px]">
                                        |
                                      </span>
                                      <span className="text-[12px] font-medium text-[#209326] leading-[20px]">
                                        Wed, Dec 20 2025
                                      </span>
                                    </div>
                                  </div>
                                  <p className="text-[14px] font-medium text-[#4b5772] leading-[20px]">
                                    Delhi
                                  </p>
                                  <p className="text-[11px] font-normal text-[#7a85a0] leading-[16px]">
                                    DEL - Indira Gandhi International Airport (
                                    <span className="font-medium text-[#25304b]">
                                      T2
                                    </span>
                                    )
                                  </p>
                                </div>
                                <div className="absolute left-[3px] top-[20px] w-[1px] h-[104px] bg-[#d7e1e9]" />
                              </div>
                            </div>

                            <div className="flex items-center gap-[6px] py-[2px]">
                              <div className="flex items-center gap-[4px]">
                                <img
                                  src="/assets/pdp/checkin-bag.svg"
                                  alt=""
                                  className="w-[12px] h-[12px]"
                                />
                                <span className="text-[10px] text-[#7a85a0] leading-[16px]">
                                  Check-in : 15KG
                                </span>
                              </div>
                              <span className="text-[14px] font-extralight text-[#d7e1e9] leading-[16px]">
                                |
                              </span>
                              <div className="flex items-center gap-[4px]">
                                <img
                                  src="/assets/pdp/cabin-bag.svg"
                                  alt=""
                                  className="w-[12px] h-[12px]"
                                />
                                <span className="text-[10px] text-[#7a85a0] leading-[16px]">
                                  Cabin : 7KG
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="w-full mt-[32px]">
            {/* 6E Fare Hold Banner - always visible for selection */}
            <div className="w-full bg-[#d1efff] rounded-t-[16px] px-[48px] py-[16px] flex items-center justify-between shadow-[0px_1px_12px_rgba(28,108,159,0.08)] backdrop-blur-[22px]">
              <div className="flex-1 flex flex-col gap-[8px]">
                <div className="flex items-center gap-[8px]">
                  <img
                    src="/assets/pdp/farehold-icon.svg"
                    alt=""
                    className="w-[24px] h-[24px]"
                  />
                  <span className="font-bauhaus text-[24px] font-medium text-[#25304b] leading-[28px]">
                    6E Fare <span className="text-[#218946]">Hold</span>
                  </span>
                </div>
                <p className="text-[14px] font-normal text-[#25304b] leading-[20px]">
                  Hold your fare now and pay later. Stay protected from
                  unlimited fare hikes.
                </p>
              </div>
              <div className="flex gap-[16px] items-center">
                {[
                  { hours: "50", price: "\u20B9360" },
                  { hours: "72", price: "\u20B9430" },
                  { hours: "96", price: "\u20B9500" },
                ].map((option) => (
                  <button
                    key={option.hours}
                    onClick={() =>
                      setFareHoldOption(
                        fareHoldOption === option.hours
                          ? null
                          : (option.hours as "50" | "72" | "96"),
                      )
                    }
                    className={`w-[120px] h-[64px] rounded-[8px] bg-white overflow-hidden relative ${
                      fareHoldOption === option.hours
                        ? "border-2 border-[#000099]"
                        : "border border-[#e2ebf2]"
                    }`}
                  >
                    <div className="absolute left-[9px] top-[10px]">
                      <p className="font-bauhaus text-[20px] font-medium text-[#25304b] leading-[32px] tracking-[-0.6px]">
                        {option.hours} Hrs
                      </p>
                      <p className="text-[12px] font-normal text-[#4b5772] leading-[18px]">
                        {option.price}
                      </p>
                    </div>
                    {fareHoldOption === option.hours && (
                      <img
                        src="/assets/pdp/check-icon.svg"
                        alt=""
                        className="absolute top-[3px] right-[5px] w-[20px] h-[20px]"
                      />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Bottom Sticky Bar */}
            <div className="w-full rounded-t-[12px] overflow-hidden drop-shadow-[0px_-12px_12px_rgba(76,93,158,0.08)]">
              <div className="bg-[rgba(237,240,247,0.72)] backdrop-blur-[12px] px-[64px] pt-[16px] pb-[24px] shadow-[0px_-12px_24px_rgba(76,93,158,0.08)]">
                <div className="flex items-end justify-end">
                  <div className="flex items-end gap-[32px]">
                    {/* Price section - changes based on fare hold selection */}
                    <div className="relative">
                      {fareHoldOption ? (
                        <>
                          <div className="flex items-center gap-0">
                            <span className="text-[14px] font-medium text-[#000099] leading-[20px]">
                              PAY NOW{" "}
                            </span>
                            <span className="text-[14px] font-medium text-[#7a85a0] leading-[20px]">
                              +
                            </span>
                            <span className="text-[14px] font-medium text-[#7a85a0] leading-[20px] ml-[84px]">
                              REMAINING AMOUNT
                            </span>
                          </div>
                          <div className="flex items-center">
                            <span className="font-bauhaus text-[24px] font-medium text-[#000099] leading-[32px] tracking-[-0.6px]">
                              {"\u20B9"}
                              {fareHoldPrices[fareHoldOption]}
                            </span>
                            <span className="font-bauhaus text-[24px] font-medium text-[#25304b] leading-[32px] tracking-[-0.6px]">
                              {"  "}
                            </span>
                            <span className="font-bauhaus text-[24px] font-medium text-[#7a85a0] leading-[32px] tracking-[-0.6px]">
                              +
                            </span>
                            <span className="font-bauhaus text-[24px] font-medium text-[#7a85a0] leading-[32px] tracking-[-0.6px] ml-[4px]">
                              {"\u20B9"}
                              {totalFare}
                            </span>
                          </div>
                          <p className="text-[14px] font-medium text-[#000099] underline leading-[20px] mt-[4px] cursor-pointer">
                            View details
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-[12px] font-normal text-[#7a85a0] leading-[18px]">
                            Total fare
                          </p>
                          <span className="font-bauhaus text-[28px] font-medium text-[#25304b] leading-[36px] tracking-[-0.6px]">
                            {"\u20B9"}
                            {totalFare}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Buttons - disabled until form valid */}
                    <div className="flex items-center gap-[16px]">
                      <button
                        disabled={!isFormValid}
                        className={`h-[48px] min-w-[120px] px-[24px] border-2 rounded-full flex items-center justify-center transition-opacity ${
                          isFormValid
                            ? "border-[#000099] bg-white cursor-pointer"
                            : "border-[#c8d1dc] bg-white cursor-not-allowed opacity-50"
                        }`}
                      >
                        <span
                          className={`text-[16px] font-semibold leading-[24px] ${isFormValid ? "text-[#000099]" : "text-[#c8d1dc]"}`}
                        >
                          Next
                        </span>
                      </button>
                      <button
                        disabled={!isFormValid}
                        className={`h-[48px] min-w-[120px] px-[24px] rounded-full flex items-center justify-center transition-opacity ${
                          isFormValid
                            ? "bg-[#000099] cursor-pointer"
                            : "bg-[#c8d1dc] cursor-not-allowed opacity-50"
                        }`}
                      >
                        <span className="text-[16px] font-semibold text-white leading-[24px]">
                          Skip to Payment
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </CopilotSidebar>
    </TTSProvider>
  );
}
