import Link from "next/link";
import { Check, Info, AlertTriangle, Car, DollarSign, Lightbulb, Building2 } from "lucide-react";

/**
 * Sydney Location Editorial Content (Workstream D visual polish).
 * Every single paragraph, link, price range, tip, and footnote is preserved verbatim.
 */
export function SydneyContent() {
  return (
    <div className="space-y-10">
      {/* Intro & Booking Overview Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-5 text-slate-600 text-[15px] leading-relaxed">
        <div className="flex items-center gap-2.5 text-slate-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 text-[#ea580c]">
            <Car className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3 className="text-xl font-extrabold tracking-tight text-slate-950">
            Comparing Car Rental Options in Sydney
          </h3>
        </div>
        <p>
          Are you looking to explore the beautiful areas of Sydney, Australia, at your own convenience and according to your preferred schedule, or are you thinking about renting a car in Sydney? Hire Car Marketplace can help you find suitable options. Hire Car Marketplace recommends comparing different vehicle categories before booking to potentially save up to 30% on car rentals. Choose an economy car for city driving, an SUV for family trips and longer journeys, or a larger vehicle if you need extra space for passengers and luggage. Where possible, book in advance so you can access more vehicle options and potentially find better rates based on your needs.
        </p>
        <p>
          Travellers should also consider city pickup locations, as they can be a convenient alternative to collecting a vehicle from the airport. Before finalising your rental booking, check the mileage limits, understand what is included in the insurance, and ask about excess, fuel, tolls, and other charges to avoid unexpected fees later.
        </p>
        <div className="rounded-xl bg-amber-50/90 p-4 sm:p-5 border border-amber-200/80 flex gap-3.5 text-amber-900">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-sm leading-relaxed">
            <strong>Most importantly, don&apos;t compare only the daily rate.</strong> Instead, compare the total rental cost. This is because the cheapest advertised rate may not include all additional expenses.
          </p>
        </div>
        <p>
          For a better city travel experience in Sydney, plan your route, parking, toll roads, and day trips in advance. Hire Car Marketplace helps travellers compare different rental options and find the right vehicle according to their Sydney travel plans. Simply follow these easy steps and you will be ready for your journey: first, visit the website to make your booking, choose your preferred location in Sydney, and select an{" "}
          <Link href="/locations/sydney/suv" className="font-semibold text-[#ea580c] hover:underline">SUV</Link>,{" "}
          <Link href="/locations/sydney/sedan" className="font-semibold text-[#ea580c] hover:underline">sedan</Link>,{" "}
          <Link href="/locations/sydney/luxury" className="font-semibold text-[#ea580c] hover:underline">luxury</Link>,{" "}
          <Link href="/locations/sydney/sports-car" className="font-semibold text-[#ea580c] hover:underline">sports car</Link>,{" "}
          <Link href="/locations/sydney/van" className="font-semibold text-[#ea580c] hover:underline">van</Link>,{" "}
          or other vehicle according to your preferences and requirements. You will find several car rental options to choose from. Next, let us know the date and time when you would like to collect the vehicle. Once you have selected your vehicle, it is time to finalise your booking. Simply provide your personal details, and your booking will be confirmed.
        </p>
        <p>
          If you are looking for{" "}
          <Link href="/locations/sydney" className="font-semibold text-[#ea580c] hover:underline">car rental in Sydney</Link>{" "}
          without spending too much of your travel budget, the good news is that comparing vehicle types, booking dates, pickup locations, and rental terms before making payment can help you find affordable options.
        </p>
        <p>
          Current Sydney listings may offer small cars from around $45 per day, although prices can vary significantly depending on the vehicle, season, and supplier. Whether you need a compact car for city driving, an SUV for a road trip, or a people mover for your family, comparing your options carefully can help you find better value.
        </p>
      </section>

      {/* Price Comparison Table — Brand-Orange Header, Zebra Rows, Rounded Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs">
        <div className="flex items-center gap-2.5 mb-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 text-[#ea580c]">
            <DollarSign className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-950">
            Sydney Car Rental Price Comparison by Vehicle Type
          </h3>
        </div>
        <p className="text-slate-600 text-[15px] leading-relaxed mb-6">
          The cost of a rental car in Sydney varies according to the vehicle, rental period, season, location, availability and insurance options. Instead of focusing only on the advertised daily rate, check the total booking cost, including applicable fees, excess, additional drivers and optional extras.
        </p>
        <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-2xs">
          <table className="w-full text-left text-sm text-slate-700 border-collapse">
            <thead className="bg-[#ea580c] text-white font-semibold">
              <tr>
                <th scope="col" className="px-5 py-3.5 text-xs uppercase tracking-wider">Vehicle Type</th>
                <th scope="col" className="px-5 py-3.5 text-xs uppercase tracking-wider">Typical Daily Price Range*</th>
                <th scope="col" className="px-5 py-3.5 text-xs uppercase tracking-wider">Best For</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              <tr className="odd:bg-white even:bg-slate-50/80 hover:bg-orange-50/40 transition-colors">
                <td className="px-5 py-3.5 font-semibold text-slate-950">Economy car</td>
                <td className="px-5 py-3.5 font-semibold text-slate-900 whitespace-nowrap">AUD $40–$80</td>
                <td className="px-5 py-3.5 text-slate-600">Solo travellers and couples</td>
              </tr>
              <tr className="odd:bg-white even:bg-slate-50/80 hover:bg-orange-50/40 transition-colors">
                <td className="px-5 py-3.5 font-semibold text-slate-950">Compact car</td>
                <td className="px-5 py-3.5 font-semibold text-slate-900 whitespace-nowrap">AUD $45–$90</td>
                <td className="px-5 py-3.5 text-slate-600">City trips and small families</td>
              </tr>
              <tr className="odd:bg-white even:bg-slate-50/80 hover:bg-orange-50/40 transition-colors">
                <td className="px-5 py-3.5 font-semibold text-slate-950">Mid-size sedan</td>
                <td className="px-5 py-3.5 font-semibold text-slate-900 whitespace-nowrap">AUD $60–$110</td>
                <td className="px-5 py-3.5 text-slate-600">Business and longer journeys</td>
              </tr>
              <tr className="odd:bg-white even:bg-slate-50/80 hover:bg-orange-50/40 transition-colors">
                <td className="px-5 py-3.5 font-semibold text-slate-950">SUV</td>
                <td className="px-5 py-3.5 font-semibold text-slate-900 whitespace-nowrap">AUD $70–$140</td>
                <td className="px-5 py-3.5 text-slate-600">Families and road trips</td>
              </tr>
              <tr className="odd:bg-white even:bg-slate-50/80 hover:bg-orange-50/40 transition-colors">
                <td className="px-5 py-3.5 font-semibold text-slate-950">7-seater</td>
                <td className="px-5 py-3.5 font-semibold text-slate-900 whitespace-nowrap">AUD $90–$170+</td>
                <td className="px-5 py-3.5 text-slate-600">Larger families or groups</td>
              </tr>
              <tr className="odd:bg-white even:bg-slate-50/80 hover:bg-orange-50/40 transition-colors">
                <td className="px-5 py-3.5 font-semibold text-slate-950">Luxury car</td>
                <td className="px-5 py-3.5 font-semibold text-slate-900 whitespace-nowrap">AUD $150–$300+</td>
                <td className="px-5 py-3.5 text-slate-600">Premium travel and special occasions</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="mt-3 text-xs text-slate-500 italic">
          *Indicative ranges only. Actual prices change based on dates, supplier, vehicle availability, location, insurance and extras.
        </div>
        <p className="mt-4 text-[15px] leading-relaxed text-slate-600">
          If you need a car for several days, compare the total rental price, rather than multiplying the cheapest daily rate by the number of days. Weekend demand, school holidays and major events can also affect availability and pricing.
        </p>
      </section>

      {/* Tips Section — Elevated Icon Cards Grid */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs">
        <div className="flex items-center gap-2.5 mb-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 text-[#ea580c]">
            <Lightbulb className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-950">
            Sydney Car Hire Tips
          </h3>
        </div>
        <p className="text-slate-600 text-[15px] leading-relaxed mb-6">
          Before you book a hire car in Sydney, spend a few minutes checking the details. That small effort can save you money and a headache later.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {[
            { title: "Book according to your actual needs", desc: "A small hatchback makes sense for city driving, while an SUV may be better for a family road trip." },
            { title: "Check the fuel policy", desc: "“Full to full” is usually straightforward because you return the vehicle with the same fuel level." },
            { title: "Understand the excess", desc: "A cheap rental can become less cheap if you overlook the damage excess or insurance conditions." },
            { title: "Inspect the vehicle", desc: "Take photos or video of existing scratches, dents and other visible damage before leaving the pickup location." },
            { title: "Check parking arrangements", desc: "Sydney’s CBD can make parking feel like a competitive sport. If your hotel offers parking, check the additional cost before booking." },
          ].map((tip, idx) => (
            <div
              key={idx}
              className="flex gap-3.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-5 hover:border-orange-200 hover:bg-white transition-colors"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-100 text-[#ea580c]">
                <Check className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <strong className="block text-slate-950 font-bold text-sm mb-1">{tip.title}</strong>
                <span className="text-sm text-slate-600 leading-relaxed">{tip.desc}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-6 rounded-xl bg-blue-50/90 p-4 sm:p-5 border border-blue-200/70 flex gap-3.5 text-blue-950">
          <Info className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-sm leading-relaxed">
            If you are an overseas visitor, check your licence requirements before driving. NSW Government states that eligible temporary overseas visitors can generally drive using a current overseas licence for up to six months, subject to the applicable conditions. If the licence is not in English, an English translation or International Driving Permit is required.
          </p>
        </div>
      </section>

      {/* Top Car Rental Companies in Sydney */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
            <Building2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-950">
            Top Car Rental Companies in Sydney
          </h3>
        </div>
        <p className="text-slate-600 text-[15px] leading-relaxed">
          Sydney has a competitive car rental market with international and local providers offering different vehicle categories and rental conditions. Well-known rental brands include Avis, Budget, <a href="http://hire.com.au" className="font-semibold text-[#ea580c] hover:underline" target="_blank" rel="noreferrer">car hire.com.au</a>, <a href="https://www.hertz.com.au/rentacar/reservation/" className="font-semibold text-[#ea580c] hover:underline" target="_blank" rel="noreferrer">Hertz</a>, Thrifty and SIXT, alongside independent rental businesses.
        </p>
        <p className="text-slate-600 text-[15px] leading-relaxed">
          Rather than choosing a company purely because it has a familiar name, compare the vehicle available for your dates, total price, pickup location, included kilometres, insurance conditions and customer requirements. A good rental deal is not necessarily the one with the lowest headline price. It is the one that gives you the right vehicle, clear conditions and reasonable overall cost.
        </p>
      </section>
    </div>
  );
}
