import { useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Play, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter } from "@/components/ui/card";

type VerifyStatus = "processing" | "verified" | "unverified" | "error";

type VerifyResult = {
  id: string;
  domain: string;
  companyName: string | null;
  verified: boolean | null;
  reason: string | null;
  status: VerifyStatus;
  errorMessage: string | null;
  processedAt: string | null;
};

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [totalDomains, setTotalDomains] = useState(0);
  const [processedDomains, setProcessedDomains] = useState(0);
  const [results, setResults] = useState<VerifyResult[]>([]);
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleUpload = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!file) {
      toast({ title: "File required", description: "Please select an Excel file.", variant: "destructive" });
      return;
    }
    if (!category.trim()) {
      toast({ title: "Category required", description: "Please enter a business category.", variant: "destructive" });
      return;
    }

    setIsVerifying(true);
    setProcessedDomains(0);
    setTotalDomains(0);
    setResults([]);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const parseRes = await fetch("/api/jobs/parse", {
        method: "POST",
        body: formData,
      });

      if (!parseRes.ok) {
        const error = await parseRes.json().catch(() => null);
        throw new Error(error?.error || "Failed to parse file");
      }

      const parsePayload = (await parseRes.json()) as { domains: string[] };
      const domains = parsePayload.domains ?? [];
      setTotalDomains(domains.length);

      const finalResults: VerifyResult[] = [];

      for (const domain of domains) {
        setResults((prev) => [
          ...prev,
          {
            id: `pending-${domain}`,
            domain,
            companyName: null,
            verified: null,
            reason: null,
            status: "processing",
            errorMessage: null,
            processedAt: null,
          },
        ]);

        const verifyRes = await fetch("/api/jobs/verify-domain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ domain, category }),
        });

        let row: VerifyResult;
        if (!verifyRes.ok) {
          const error = await verifyRes.json().catch(() => null);
          row = {
            id: `error-${domain}-${Date.now()}`,
            domain,
            companyName: null,
            verified: false,
            reason: null,
            status: "error",
            errorMessage: error?.error || "Verification failed",
            processedAt: new Date().toISOString(),
          };
        } else {
          row = (await verifyRes.json()) as VerifyResult;
        }

        finalResults.push(row);
        setResults((prev) => prev.map((item) => (item.domain === domain ? row : item)));
        setProcessedDomains((value) => value + 1);
      }

      setResults(finalResults);
      toast({ title: "Verification complete", description: "Click Download Excel to save results." });
    } catch (err: any) {
      toast({ title: "Verification failed", description: err.message, variant: "destructive" });
    } finally {
      setIsVerifying(false);
    }
  };

  const progress = totalDomains > 0 ? Math.round((processedDomains / totalDomains) * 100) : 0;
  const isComplete = totalDomains > 0 && processedDomains === totalDomains;
  const verifiedCount = results.filter((result) => result.status === "verified").length;
  const unverifiedCount = results.filter((result) => result.status === "unverified").length;
  const errorCount = results.filter((result) => result.status === "error").length;

  const handleDownload = async () => {
    if (!results.length) return;
    setIsDownloading(true);
    try {
      const downloadRes = await fetch("/api/jobs/download-json", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, results }),
      });
      if (!downloadRes.ok) {
        throw new Error("Could not generate Excel file");
      }
      const blob = await downloadRes.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `domain-results-${Date.now()}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
    } catch (err: any) {
      toast({
        title: "Download failed",
        description: err?.message || "Could not generate Excel file.",
        variant: "destructive",
      });
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="p-8 h-full overflow-auto">
      <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <div className="space-y-2 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Verify Domains</h1>
          <p className="text-muted-foreground">Upload your list of company domains and qualify them against your target category.</p>
        </div>

        <Card className="border-border shadow-lg">
          <form onSubmit={handleUpload}>
            <CardContent className="pt-6 space-y-6">
              <div className="space-y-2">
                <Label htmlFor="file" className="font-semibold uppercase tracking-wider text-xs text-muted-foreground">Excel File</Label>
                <div 
                  className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer ${file ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50 bg-muted/20'}`}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input 
                    type="file" 
                    id="file" 
                    ref={fileInputRef}
                    className="hidden" 
                    accept=".xlsx,.xls,.csv" 
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                  <div className="flex flex-col items-center justify-center gap-3">
                    <div className={`p-3 rounded-full ${file ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground'}`}>
                      <FileSpreadsheet className="w-6 h-6" />
                    </div>
                    <div>
                      {file ? (
                        <p className="font-medium text-sm text-foreground">{file.name}</p>
                      ) : (
                        <p className="font-medium text-sm text-foreground">Click to upload spreadsheet</p>
                      )}
                      <p className="text-xs text-muted-foreground mt-1">.xlsx or .csv containing domain list</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="category" className="font-semibold uppercase tracking-wider text-xs text-muted-foreground">Target Category</Label>
                <Input 
                  id="category" 
                  placeholder="e.g. Home Architecture, Software Tools" 
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="font-mono text-sm h-12"
                />
              </div>
            </CardContent>
            <CardFooter className="bg-muted/30 border-t p-6">
              <Button type="submit" className="w-full h-12 text-base gap-2" disabled={isVerifying || !file || !category.trim()}>
                {isVerifying ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5 fill-current" />}
                {isVerifying ? "Verifying..." : "Run Verification"}
              </Button>
            </CardFooter>
          </form>
        </Card>

        {(isVerifying || results.length > 0) && (
          <Card className="border-primary/20 shadow-sm">
            <CardContent className="pt-6 space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-semibold">Verification Progress</h2>
                  <p className="text-sm text-muted-foreground">
                    {processedDomains} / {totalDomains} processed
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {isComplete && (
                    <Button onClick={handleDownload} disabled={isDownloading} className="gap-2">
                      {isDownloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                      Download Excel
                    </Button>
                  )}
                  <div className="text-3xl font-mono">{progress}%</div>
                </div>
              </div>

              <Progress value={progress} className="h-3 rounded-full overflow-hidden bg-muted" />

              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1 p-4 rounded-md border bg-card">
                  <p className="text-sm text-muted-foreground font-medium uppercase tracking-wider">Verified</p>
                  <p className="text-2xl font-mono font-semibold text-primary">{verifiedCount}</p>
                </div>
                <div className="space-y-1 p-4 rounded-md border bg-card">
                  <p className="text-sm text-muted-foreground font-medium uppercase tracking-wider">Unverified</p>
                  <p className="text-2xl font-mono font-semibold text-muted-foreground">{unverifiedCount}</p>
                </div>
                <div className="space-y-1 p-4 rounded-md border bg-card">
                  <p className="text-sm text-muted-foreground font-medium uppercase tracking-wider">Errors</p>
                  <p className="text-2xl font-mono font-semibold text-destructive">{errorCount}</p>
                </div>
              </div>

              <div className="border rounded-md divide-y bg-card overflow-hidden max-h-96 overflow-y-auto">
                {results.slice(0, 100).map((result) => (
                  <div key={result.id} className="p-3 flex items-center justify-between text-sm">
                    <div className="flex items-center gap-3">
                      {result.status === "verified" ? (
                        <CheckCircle2 className="w-4 h-4 text-primary" />
                      ) : result.status === "unverified" ? (
                        <XCircle className="w-4 h-4 text-muted-foreground" />
                      ) : result.status === "error" ? (
                        <AlertCircle className="w-4 h-4 text-destructive" />
                      ) : (
                        <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                      )}
                      <span className="font-mono">{result.domain}</span>
                    </div>
                    <Badge
                      variant={
                        result.status === "verified"
                          ? "default"
                          : result.status === "unverified"
                            ? "secondary"
                            : result.status === "error"
                              ? "destructive"
                              : "outline"
                      }
                    >
                      {result.status}
                    </Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
