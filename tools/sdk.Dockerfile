FROM blood-playground:0.0.26
# blood pkg resolves the official packages with Git at the compiler's tag.
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*
