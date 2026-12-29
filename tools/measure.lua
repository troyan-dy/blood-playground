-- Keep this callback off the request path. wrk collects latency in microseconds.
function init(args)
  if args[1] == "echo" then
    wrk.method = "POST"
    wrk.body = string.rep("abcdefgh", 128)
    wrk.headers["Content-Type"] = "application/octet-stream"
  end
end

function done(summary, latency, requests)
  local e = summary.errors
  local errors = e.connect + e.read + e.write + e.status + e.timeout
  if errors > 0 then
    io.write(string.format("connect=%d read=%d write=%d status=%d timeout=%d\n",e.connect,e.read,e.write,e.status,e.timeout))
  end
  io.write(string.format('{"seconds":%.6f,"requests":%d,"bytes":%d,"errors":%d,"timeouts":%d,"status":%d,"connect":%d,"read":%d,"write":%d,"rps":%.2f,"p50":%d,"p95":%d,"p99":%d}\n',
    summary.duration / 1000000, summary.requests, summary.bytes, errors, e.timeout, e.status, e.connect, e.read, e.write,
    summary.requests * 1000000 / summary.duration,
    latency:percentile(50), latency:percentile(95), latency:percentile(99)))
end
