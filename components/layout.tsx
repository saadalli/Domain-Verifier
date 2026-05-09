import { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { LayoutDashboard, UploadCloud, Activity, Download } from "lucide-react";
import { useGetStats } from "@workspace/api-client-react";

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const [location] = useLocation();
  const numberFormatter = new Intl.NumberFormat();

  const navItems = [
    { href: "/", label: "New Verification", icon: UploadCloud },
    { href: "/jobs", label: "Job History", icon: LayoutDashboard },
  ];

  const { data: stats } = useGetStats();
  const formatCount = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? numberFormatter.format(parsed) : "0";
  };

  const formatPercent = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? `${(parsed * 100).toFixed(1)}%` : "0.0%";
  };

  return (
    <div className="flex h-screen bg-background overflow-hidden font-sans">
      <aside className="w-64 border-r bg-card flex flex-col justify-between shrink-0">
        <div>
          <div className="h-16 flex items-center px-6 border-b">
            <div className="flex items-center gap-2 text-primary">
              <Activity className="w-5 h-5" />
              <span className="font-semibold tracking-tight text-lg">Domain Verifier</span>
            </div>
          </div>
          <nav className="p-4 space-y-1">
            {navItems.map((item) => {
              const isActive = location === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
        
        {stats && (
          <div className="p-4 m-4 bg-muted/50 rounded-lg border">
            <h4 className="text-xs font-semibold text-muted-foreground mb-3 uppercase tracking-wider">Global Stats</h4>
            <div className="space-y-2">
              <div className="flex justify-between items-center text-sm">
                <span className="text-muted-foreground">Jobs completed</span>
                <span className="font-mono text-foreground">{formatCount(stats?.completedJobs)}</span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-muted-foreground">Domains checked</span>
                <span className="font-mono text-foreground">{formatCount(stats?.totalDomainsProcessed)}</span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-muted-foreground">Verification rate</span>
                <span className="font-mono text-foreground">
                  {formatPercent(stats?.verificationRate)}
                </span>
              </div>
            </div>
          </div>
        )}
      </aside>
      
      <main className="flex-1 overflow-auto">
        <div className="h-full flex flex-col">
          {children}
        </div>
      </main>
    </div>
  );
}
