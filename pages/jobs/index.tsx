import { useListJobs } from "@workspace/api-client-react";
import { Link } from "wouter";
import { format } from "date-fns";
import { FileSpreadsheet, ChevronRight, Loader2, Download, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

export default function Jobs() {
  const { data: jobs, isLoading, error } = useListJobs();
  const { toast } = useToast();

  const handleDownload = async (e: React.MouseEvent, jobId: string) => {
    e.preventDefault();
    try {
      const res = await fetch(`/api/jobs/${jobId}/download`);
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `domain-results-${jobId}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
    } catch (err) {
      toast({ title: "Download failed", description: "Could not download the results file.", variant: "destructive" });
    }
  };

  if (isLoading) {
    return (
      <div className="p-8 h-full flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 h-full flex flex-col items-center justify-center text-destructive">
        <AlertCircle className="w-12 h-12 mb-4" />
        <h2 className="text-xl font-bold">Failed to load jobs</h2>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-6xl mx-auto w-full animate-in fade-in duration-500">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Job History</h1>
          <p className="text-muted-foreground mt-2">View and download past verification runs.</p>
        </div>
        <Link href="/">
          <Button>New Verification</Button>
        </Link>
      </div>

      <div className="border rounded-md bg-card shadow-sm overflow-hidden">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead className="font-mono text-xs uppercase tracking-wider">Job ID</TableHead>
              <TableHead className="font-mono text-xs uppercase tracking-wider">Date</TableHead>
              <TableHead className="font-mono text-xs uppercase tracking-wider">Category</TableHead>
              <TableHead className="font-mono text-xs uppercase tracking-wider">Status</TableHead>
              <TableHead className="font-mono text-xs uppercase tracking-wider text-right">Domains</TableHead>
              <TableHead className="w-[100px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {jobs?.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                  No jobs found. Run a new verification to get started.
                </TableCell>
              </TableRow>
            ) : (
              jobs?.map((job) => (
                <TableRow key={job.id} className="group">
                  <TableCell className="font-mono text-xs font-medium text-foreground">{job.id.substring(0, 8)}...</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {format(new Date(job.createdAt), "MMM d, HH:mm")}
                  </TableCell>
                  <TableCell className="text-sm font-medium">{job.category}</TableCell>
                  <TableCell>
                    <Badge variant={job.status === 'completed' ? 'default' : job.status === 'failed' ? 'destructive' : 'secondary'} className="capitalize">
                      {job.status === 'completed' && <CheckCircle2 className="w-3 h-3 mr-1" />}
                      {job.status === 'processing' && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
                      {job.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono text-sm">
                    {job.processedDomains} / {job.totalDomains}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      {job.status === 'completed' && (
                        <Button variant="ghost" size="icon" onClick={(e) => handleDownload(e, job.id)} title="Download Excel">
                          <Download className="w-4 h-4 text-muted-foreground" />
                        </Button>
                      )}
                      <Link href={`/jobs/${job.id}`}>
                        <Button variant="ghost" size="icon" title="View Details">
                          <ChevronRight className="w-4 h-4 text-muted-foreground" />
                        </Button>
                      </Link>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
