import { useRoute, Link } from "wouter";
import { useGetJob, getGetJobQueryKey, useGetJobResults, getGetJobResultsQueryKey } from "@workspace/api-client-react";
import { ArrowLeft, CheckCircle2, XCircle, AlertCircle, Loader2, Download, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

export default function JobDetail() {
  const [, params] = useRoute("/jobs/:id");
  const id = params?.id;
  const { toast } = useToast();

  const { data: job, isLoading: isLoadingJob } = useGetJob(id!, {
    query: {
      enabled: !!id,
      queryKey: id ? getGetJobQueryKey(id) : ["dummy"],
      refetchInterval: (query) => {
        const status = query.state.data?.status;
        return status === "pending" || status === "processing" ? 2000 : false;
      },
    }
  });

  const { data: results, isLoading: isLoadingResults } = useGetJobResults(id!, {
    query: {
      enabled: !!id,
      queryKey: id ? getGetJobResultsQueryKey(id) : ["dummy"],
      refetchInterval: (query) => {
        return job?.status === "pending" || job?.status === "processing" ? 2000 : false;
      },
    }
  });

  const handleDownload = async () => {
    if (!id) return;
    try {
      const res = await fetch(`/api/jobs/${id}/download`);
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `domain-results-${id}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
    } catch (err) {
      toast({ title: "Download failed", description: "Could not download the results file.", variant: "destructive" });
    }
  };

  if (!id) return null;

  if (isLoadingJob) {
    return (
      <div className="p-8 h-full flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!job) {
    return (
      <div className="p-8 h-full flex flex-col items-center justify-center text-muted-foreground">
        <h2 className="text-xl font-bold text-foreground mb-2">Job not found</h2>
        <p>The verification job you requested does not exist or has been deleted.</p>
        <Link href="/jobs">
          <Button variant="outline" className="mt-4">Back to Jobs</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-6xl mx-auto w-full animate-in fade-in duration-500 space-y-8">
      <div className="flex items-center gap-4">
        <Link href="/jobs">
          <Button variant="ghost" size="icon" className="shrink-0">
            <ArrowLeft className="w-5 h-5" />
          </Button>
        </Link>
        <div className="flex-1">
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight">Job {job.id.substring(0, 8)}</h1>
            <Badge variant={job.status === 'completed' ? 'default' : job.status === 'failed' ? 'destructive' : 'secondary'} className="uppercase text-[10px]">
              {job.status}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1 font-mono text-sm">
            Category: {job.category} • Started: {format(new Date(job.createdAt), "MMM d, yyyy HH:mm")}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {job.status === 'completed' && (
            <Button onClick={handleDownload} className="gap-2">
              <Download className="w-4 h-4" />
              Export
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <Card className="shadow-none border-border/50 bg-card/50">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Total Domains</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-3xl font-mono">{job.totalDomains}</p>
          </CardContent>
        </Card>
        <Card className="shadow-none border-border/50 bg-card/50">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Verified</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-3xl font-mono text-primary">{job.verifiedCount}</p>
          </CardContent>
        </Card>
        <Card className="shadow-none border-border/50 bg-card/50">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Unverified</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-3xl font-mono text-muted-foreground">{job.unverifiedCount}</p>
          </CardContent>
        </Card>
        <Card className="shadow-none border-border/50 bg-card/50">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Errors</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-3xl font-mono text-destructive">{job.errorCount}</p>
          </CardContent>
        </Card>
      </div>

      <div className="border rounded-md bg-card shadow-sm overflow-hidden flex flex-col">
        <div className="p-4 border-b bg-muted/30 font-semibold tracking-tight">
          Domain Intelligence
        </div>
        <div className="overflow-auto max-h-[600px]">
          <Table>
            <TableHeader className="bg-muted/50 sticky top-0 z-10 shadow-sm">
              <TableRow>
                <TableHead className="font-mono text-xs uppercase tracking-wider">Domain</TableHead>
                <TableHead className="font-mono text-xs uppercase tracking-wider">Company</TableHead>
                <TableHead className="font-mono text-xs uppercase tracking-wider">Status</TableHead>
                <TableHead className="font-mono text-xs uppercase tracking-wider">AI Reasoning</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoadingResults ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-32 text-center text-muted-foreground">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto" />
                  </TableCell>
                </TableRow>
              ) : results?.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-32 text-center text-muted-foreground">
                    No domain results available.
                  </TableCell>
                </TableRow>
              ) : (
                results?.map((res) => (
                  <TableRow key={res.id}>
                    <TableCell className="font-mono text-sm font-medium">
                      <a href={`https://${res.domain}`} target="_blank" rel="noreferrer" className="hover:underline flex items-center gap-1 group">
                        {res.domain}
                        <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </a>
                    </TableCell>
                    <TableCell className="text-sm">
                      {res.companyName || <span className="text-muted-foreground italic">Unknown</span>}
                    </TableCell>
                    <TableCell>
                      <Badge variant={res.status === 'verified' ? 'default' : res.status === 'unverified' ? 'secondary' : res.status === 'error' ? 'destructive' : 'outline'}>
                        {res.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground max-w-md truncate" title={res.reason || res.errorMessage || "Processing..."}>
                      {res.reason || res.errorMessage || <span className="italic">Processing...</span>}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
