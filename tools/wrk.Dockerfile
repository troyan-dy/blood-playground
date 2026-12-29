FROM blood-playground:0.0.26-sdk
RUN apt-get update && apt-get install -y --no-install-recommends wrk && apt-get clean
ENTRYPOINT ["wrk"]
