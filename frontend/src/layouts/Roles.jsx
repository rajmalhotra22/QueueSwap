import {
  LayoutDashboard,
  Building2,
  Users,
  Contact,
  Radio,
  Ticket,
  CalendarDays,
  ArrowLeftRight,
  IndianRupee,
  Layers,
  ChartColumn,
  FileText,
  MessagesSquare,
  Star,
  Bell,
  History,
  Settings,
  Store,
  Network,
  Scissors,
  Monitor,
  UserPlus,
  Receipt,
  ScanLine,
  Compass,
  Heart,
  LifeBuoy,
  UserRound,
} from "lucide-react";
const names = {
  Dashboard: ["Dashboard", "डैशबोर्ड", LayoutDashboard],
  Businesses: ["Business Management", "व्यवसाय प्रबंधन", Building2],
  People: ["Customer Management", "ग्राहक प्रबंधन", Users],
  Team: ["Staff Management", "कर्मचारी प्रबंधन", Contact],
  Live: ["Live Queues", "लाइव कतारें", Radio],
  Tokens: ["Token Management", "टोकन प्रबंधन", Ticket],
  Appointments: ["Appointments", "अपॉइंटमेंट", CalendarDays],
  Swaps: ["Swap Requests", "बदलाव अनुरोध", ArrowLeftRight],
  Revenue: ["Revenue", "आय", IndianRupee],
  Plans: ["Subscriptions", "सदस्यताएँ", Layers],
  Analytics: ["Analytics", "विश्लेषण", ChartColumn],
  Insights: ["Reports", "रिपोर्ट", FileText],
  Help: ["Complaints", "शिकायतें", MessagesSquare],
  Reviews: ["Reviews", "समीक्षाएँ", Star],
  Inbox: ["Notifications", "सूचनाएँ", Bell],
  Audit: ["Audit Logs", "गतिविधि लॉग", History],
  Account: ["Settings", "सेटिंग्स", Settings],
  Business: ["My Business", "मेरा व्यवसाय", Store],
  Services: ["Services", "सेवाएँ", Scissors],
  Counters: ["Counters", "काउंटर", Monitor],
  Walk: ["Walk-in Tokens", "वॉक-इन टोकन", UserPlus],
  Invoices: ["Invoices", "चालान", Receipt],
  Counter: ["My Counter", "मेरा काउंटर", Monitor],
  Scanner: ["QR Scanner", "क्यूआर स्कैनर", ScanLine],
  History: ["Service History", "सेवा इतिहास", History],
  Performance: ["My Performance", "मेरा प्रदर्शन", ChartColumn],
  Explore: ["Explore Businesses", "व्यवसाय खोजें", Compass],
  Saved: ["Favourites", "पसंदीदा", Heart],
  Bookings: ["Booking History", "बुकिंग इतिहास", History],
  Queue: ["Queue", "कतार", Radio],
  Manage: ["Manage", "प्रबंधन", Settings],
};
const sidebars = {
  admin:
    "Dashboard Businesses People Team Live Tokens Appointments Swaps Revenue Plans Analytics Insights Help Reviews Inbox Audit Account",
  owner:
    "Dashboard Business Businesses Team Services Counters Live Appointments Walk Swaps Revenue Invoices Reviews Insights Account",
  staff:
    "Dashboard Counter Live Walk Scanner Appointments History Performance Inbox Account",
  customer:
    "Dashboard Explore Tokens Appointments Swaps Saved Bookings Inbox Help Account",
};
const overrides = {
  owner: {
    Businesses: ["Branches", "शाखाएँ", Network],
    Swaps: ["Swap Management", "बदलाव प्रबंधन"],
    Revenue: ["Payments", "भुगतान"],
  },
  staff: {
    Live: ["Live Queue", "लाइव कतार"],
    Walk: ["Walk-in Token", "वॉक-इन टोकन"],
  },
  customer: {
    Tokens: ["My Tokens", "मेरे टोकन"],
    Help: ["Help Centre", "सहायता केंद्र", LifeBuoy],
    Account: ["My Profile", "मेरी प्रोफ़ाइल", UserRound],
  },
};
export const navigation = (role) =>
  (sidebars[role] || "")
    .split(" ")
    .filter(Boolean)
    .map((id) => {
      const [label, hi, Icon = names[id][2]] =
        overrides[role]?.[id] || names[id];
      return {
        id,
        label,
        hi,
        Icon,
        slug: label.toLowerCase().replaceAll(" ", "-"),
      };
    });
export const roles = {
  admin: "Super Admin",
  owner: "Business Owner",
  staff: "Staff",
  customer: "Customer",
};
export const layouts = {
  admin: function AdminLayout({ children }) {
    return <main className="controlroom">{children}</main>;
  },
  owner: function OwnerLayout({ children }) {
    return <main className="operations">{children}</main>;
  },
  staff: function StaffLayout({ children }) {
    return <main className="reception">{children}</main>;
  },
  customer: function CustomerLayout({ children }) {
    return <main className="personal">{children}</main>;
  },
};
export function routes(role) {
  return [
    ...navigation(role),
    ...[
      "Queue",
      ...(["admin", "owner"].includes(role) ? ["Manage"] : []),
      ...(["staff", "owner", "admin"].includes(role)
        ? ["Explore", "Bookings"]
        : []),
    ].map((id) => ({
      id,
      label: names[id][0],
      hi: names[id][1],
      slug: id.toLowerCase(),
    })),
  ];
}
