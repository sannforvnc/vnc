FROM ubuntu:22.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends openjdk-17-jre tigervnc-standalone-server tigervnc-tools socat fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY freej2me.jar /opt/freej2me.jar
COPY run.sh /opt/run.sh
RUN chmod 644 /opt/run.sh /opt/freej2me.jar && mkdir /save && chown 12001:12001 /save
USER 12001:12001
WORKDIR /save
ENV HOME=/save DISPLAY=:55
ENTRYPOINT ["bash","/opt/run.sh"]
