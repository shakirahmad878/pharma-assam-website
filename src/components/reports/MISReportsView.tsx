import React from 'react';
import { Doctor, Chemist, Product, DCRRecord } from '../../types';
import { Badge } from '../common/Badge';
import { 
  BarChart3, 
  Download, 
  Stethoscope, 
  CheckCircle2
} from 'lucide-react';

interface MISReportsViewProps {
  doctors: Doctor[];
  chemists: Chemist[];
  products: Product[];
  dcrLogs: DCRRecord[];
}

export const MISReportsView: React.FC<MISReportsViewProps> = ({
  doctors = [],
  chemists = [],
  products = [],
  dcrLogs = [],
}) => {
  const safeDoctors = Array.isArray(doctors) ? doctors : [];
  const safeDcrLogs = Array.isArray(dcrLogs) ? dcrLogs : [];

  const handleExportCSV = (reportTitle: string) => {
    const rows = [
      ['Doctor Name', 'Specialty', 'Tier', 'Monthly Target', 'DCR Logged', 'Geofence Verified', 'Target Coverage', 'Geofence Radius (m)'],
      ...safeDoctors.map((doc) => {
        const docLogs = safeDcrLogs.filter(
          (d) =>
            d.doctorOrChemistId === doc.id ||
            (d.clientName && doc.name && d.clientName.trim().toLowerCase() === doc.name.trim().toLowerCase())
        );
        const verifiedCount = docLogs.filter((d) => d.isGeofenceVerified).length;
        const targetCov = doc.monthlyVisitTarget > 0 ? `${Math.round((docLogs.length / doc.monthlyVisitTarget) * 100)}%` : 'No Target';
        return [
          doc.name || '',
          doc.specialty || '',
          doc.tier || '',
          String(doc.monthlyVisitTarget ?? 0),
          String(docLogs.length),
          String(verifiedCount),
          targetCov,
          String(doc.geofenceRadiusMeters ?? 100),
        ];
      }),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const totalPob = safeDcrLogs.reduce((acc, curr) => acc + (curr?.pobAmount || 0), 0);
  const geofenceVerifiedCount = safeDcrLogs.filter((d) => d.isGeofenceVerified).length;
  const geofencePct = safeDcrLogs.length > 0 ? `${Math.round((geofenceVerifiedCount / safeDcrLogs.length) * 100)}%` : 'N/A';
  const totalTarget = safeDoctors.reduce((acc, d) => acc + (d.monthlyVisitTarget || 0), 0);
  const coveragePct = totalTarget > 0 ? `${Math.round((safeDcrLogs.length / totalTarget) * 100)}%` : 'N/A';

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="neu-card p-5 border border-[#DCE4EB] bg-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
        <div>
          <h2 className="text-xl font-bold text-[#10243A] flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-200 text-[#137F83] flex items-center justify-center font-bold">
              <BarChart3 className="w-4 h-4 text-[#137F83]" />
            </div>
            Executive Management Information System (MIS) Analytics
          </h2>
          <p className="text-xs text-[#64748B] mt-1">
            Doctor coverage compliance, secondary sales POB conversion, and field telemetry audit exports.
          </p>
        </div>

        <button
          onClick={() => handleExportCSV('Executive Summary Report')}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer bg-[#10243A] hover:bg-[#182F49] text-white transition-all shadow-xs"
        >
          <Download className="w-4 h-4 stroke-[2.5]" />
          Export All MIS Reports (CSV)
        </button>
      </div>

      {/* Key Metric Summary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="neu-card p-5 border border-[#DCE4EB] bg-white space-y-2 shadow-xs">
          <span className="text-xs font-bold text-[#64748B] uppercase">Doctor Call Coverage</span>
          <h3 className="text-2xl font-bold text-[#137F83]">{coveragePct}</h3>
          <p className="text-xs text-[#64748B]">
            {totalTarget > 0
              ? `${safeDcrLogs.length} of ${totalTarget} planned monthly visits logged.`
              : `${safeDcrLogs.length} visits logged across ${safeDoctors.length} doctors.`}
          </p>
        </div>

        <div className="neu-card p-5 border border-[#DCE4EB] bg-white space-y-2 shadow-xs">
          <span className="text-xs font-bold text-[#64748B] uppercase">Total POB Booked</span>
          <h3 className="text-2xl font-bold text-[#10243A]">
            {totalPob > 0 ? `₹${totalPob.toLocaleString()}` : '₹0'}
          </h3>
          <p className="text-xs text-[#64748B]">
            {totalPob > 0 ? 'Secondary sales logged in DCR records.' : 'No POB amounts recorded in DCR logs yet.'}
          </p>
        </div>

        <div className="neu-card p-5 border border-[#DCE4EB] bg-white space-y-2 shadow-xs">
          <span className="text-xs font-bold text-[#64748B] uppercase">GPS Verification Accuracy</span>
          <h3 className="text-2xl font-bold text-emerald-600">{geofencePct}</h3>
          <p className="text-xs text-[#64748B]">
            {safeDcrLogs.length > 0
              ? `${geofenceVerifiedCount} of ${safeDcrLogs.length} DCR calls verified inside geofence.`
              : 'No DCR visit logs available yet.'}
          </p>
        </div>
      </div>

      {/* Doctor Performance & Coverage Table */}
      <div className="neu-card border border-[#DCE4EB] bg-white p-5 space-y-4 shadow-xs">
        <div className="flex items-center justify-between pb-3.5 border-b border-[#DCE4EB]">
          <h3 className="font-bold text-sm text-[#10243A] flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-[#137F83]" />
            Physician Visit Coverage & Geofence Adherence Matrix
          </h3>
          <button
            onClick={() => handleExportCSV('Doctor Coverage Matrix')}
            className="text-xs text-[#137F83] hover:text-[#10243A] px-3 py-1.5 rounded-xl font-semibold flex items-center gap-1.5 bg-teal-50 border border-teal-200 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" /> Export Table
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#F1F6F8] text-[#10243A] uppercase font-semibold border-b border-[#DCE4EB]">
              <tr>
                <th className="p-3">Doctor Name</th>
                <th className="p-3">Specialty</th>
                <th className="p-3">Tier</th>
                <th className="p-3">Monthly Target</th>
                <th className="p-3">Completed (DCR)</th>
                <th className="p-3">Geofence Compliance</th>
                <th className="p-3 text-right">Target Coverage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE4EB]">
              {safeDoctors.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-[#64748B]">No doctors in database.</td>
                </tr>
              ) : (
                safeDoctors.map((doc) => {
                  const docLogs = safeDcrLogs.filter(
                    (d) =>
                      d.doctorOrChemistId === doc.id ||
                      (d.clientName && doc.name && d.clientName.trim().toLowerCase() === doc.name.trim().toLowerCase())
                  );
                  const verifiedCount = docLogs.filter((d) => d.isGeofenceVerified).length;
                  const docPct = docLogs.length > 0 ? Math.round((verifiedCount / docLogs.length) * 100) : null;
                  const radiusM = doc.geofenceRadiusMeters ?? 100;
                  const targetCoverage =
                    doc.monthlyVisitTarget > 0
                      ? `${Math.round((docLogs.length / doc.monthlyVisitTarget) * 100)}%`
                      : 'No Target';

                  return (
                  <tr key={doc.id} className="hover:bg-[#F8FAFC]">
                    <td className="p-3 font-semibold text-[#10243A]">{doc.name}</td>
                    <td className="p-3 text-[#64748B]">{doc.specialty}</td>
                    <td className="p-3">
                      <Badge variant={doc.tier === 'A_PLUS' ? 'purple' : 'primary'}>{doc.tier}</Badge>
                    </td>
                    <td className="p-3 font-mono text-[#64748B]">{doc.monthlyVisitTarget}</td>
                    <td className="p-3 font-mono font-bold text-[#10243A]">{docLogs.length}</td>
                    <td className="p-3">
                      {docPct !== null ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-xl text-[11px]">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" /> {docPct}% ({verifiedCount}/{docLogs.length} · {radiusM}m)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#64748B] font-semibold bg-[#F8FAFC] border border-[#DCE4EB] px-2.5 py-1 rounded-xl text-[11px]">
                          No DCR calls ({radiusM}m)
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-[#137F83]">{targetCoverage}</td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
};
