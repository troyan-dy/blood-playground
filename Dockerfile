FROM silkeh/clang:19-bookworm@sha256:f5ce959d91f059acf5a4b3f1c19f46713c4b2881c7d7cd1d5143ca1d1412277f
ENV PATH="/opt/blood:${PATH}" BLOOD_STD_STORE="/opt/blood/std-store"
RUN --mount=type=bind,target=/release \
    echo "48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6  /release/blood-0.0.26.tar.gz" | sha256sum -c - \
    && mkdir /opt/blood && tar -xzf /release/blood-0.0.26.tar.gz -C /opt/blood && blood --version
WORKDIR /workspace
ENTRYPOINT ["blood"]
